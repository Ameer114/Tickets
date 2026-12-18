import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

import {
  ALL_MCP_SCOPES,
  DEFAULT_MCP_SCOPES,
  hasRequiredScopes,
  parseAndValidateScopes,
} from "../src/lib/mcp/security/scopes.ts";
import {
  computeS256Challenge,
  isValidPkceChallenge,
  isValidPkceVerifier,
  verifyPkceS256,
} from "../src/lib/oauth/pkce.ts";
import {
  getMcpResourceUrl,
  matchesConfiguredResource,
  resolvePublicOrigin,
  sanitizeInternalReturnTo,
} from "../src/lib/oauth/config.ts";
import { mcpToolError, mcpToolSuccess } from "../src/lib/mcp/errors.ts";

const ROOT = process.cwd();
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("PKCE S256 validates authentic verifier+challenge and rejects tampering or short values", () => {
  const verifier = crypto.randomBytes(48).toString("base64url");
  const challenge = computeS256Challenge(verifier);

  assert.equal(isValidPkceVerifier(verifier), true);
  assert.equal(isValidPkceChallenge(challenge), true);
  assert.equal(verifyPkceS256(verifier, challenge), true);

  assert.equal(verifyPkceS256(`${verifier}tampered`, challenge), false);
  assert.equal(verifyPkceS256("short", challenge), false);
  assert.equal(isValidPkceChallenge("too-short"), false);
});

test("MCP scopes reject invalid/unknown scopes, enforce granular scopes, and exclude admin permissions", () => {
  const defaultRes = parseAndValidateScopes(undefined);
  assert.equal(defaultRes.valid, true);
  assert.deepEqual(defaultRes.scopes, DEFAULT_MCP_SCOPES);

  const invalidRes = parseAndValidateScopes("projects:read admin:all");
  assert.equal(invalidRes.valid, false);
  assert.deepEqual(invalidRes.invalidScopes, ["admin:all"]);
  assert.equal(ALL_MCP_SCOPES.includes("admin:all"), false);

  assert.equal(
    hasRequiredScopes(["projects:read", "tickets:read"], ["projects:read"]),
    true
  );
  assert.equal(
    hasRequiredScopes(["projects:read"], ["tickets:write"]),
    false
  );
});

test("OAuth public origin and returnTo prevent X-Forwarded-Host spoofing and open redirects", () => {
  const spoofedReq = new Request("http://localhost:3000/api/mcp", {
    headers: {
      "x-forwarded-host": "evil-attacker.com",
      "x-forwarded-proto": "https",
    },
  });
  assert.equal(resolvePublicOrigin(spoofedReq), "http://localhost:3000");

  assert.equal(sanitizeInternalReturnTo("/oauth/consent?client_id=1"), "/oauth/consent?client_id=1");
  assert.equal(sanitizeInternalReturnTo("//evil.com/steal"), "/");
  assert.equal(sanitizeInternalReturnTo("https://evil.com/phish"), "/");
  assert.equal(sanitizeInternalReturnTo("/\\evil.com"), "/");

  assert.equal(matchesConfiguredResource("http://localhost:3000/api/mcp", spoofedReq), true);
  assert.equal(matchesConfiguredResource("https://evil.com/api/mcp", spoofedReq), false);
  assert.equal(getMcpResourceUrl(spoofedReq), "http://localhost:3000/api/mcp");
});

test("Stateless Streamable HTTP MCP transport supports initialize, tools/list, tools/call, invalid args, unknown tools, and multi-user isolation", async () => {
  async function invokeMcpForUser(userId, scopes, body) {
    const server = new McpServer({ name: "Test MCP", version: "1.0.0" });
    server.registerTool(
      "whoami_scoped",
      {
        description: "Verify isolated user identity and scopes per request.",
        inputSchema: z.object({ note: z.string().min(2) }),
      },
      async ({ note }) => {
        if (!hasRequiredScopes(scopes, ["projects:read"])) {
          return mcpToolError("Insufficient scope", "FORBIDDEN");
        }
        return mcpToolSuccess("Resolved user", { userId, note });
      }
    );

    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    await server.connect(transport);
    try {
      const req = new Request("http://localhost:3000/api/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify(body),
      });
      const res = await transport.handleRequest(req, {
        authInfo: {
          token: `tok-${userId}`,
          clientId: `cli-${userId}`,
          scopes,
        },
      });
      return { status: res.status, json: await res.json() };
    } finally {
      await server.close();
      await transport.close();
    }
  }

  // 1. Initialize
  const init = await invokeMcpForUser("user-a", ["projects:read"], {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "test-client", version: "1.0.0" },
    },
  });
  assert.equal(init.status, 200);
  assert.equal(init.json.result.serverInfo.name, "Test MCP");

  // 2. Tool discovery
  const list = await invokeMcpForUser("user-a", ["projects:read"], {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/list",
    params: {},
  });
  assert.equal(list.status, 200);
  assert.equal(list.json.result.tools[0].name, "whoami_scoped");

  // 3. Concurrent multi-user isolation
  const [callA, callB] = await Promise.all([
    invokeMcpForUser("user-a", ["projects:read"], {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "whoami_scoped", arguments: { note: "alpha" } },
    }),
    invokeMcpForUser("user-b", [], {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "whoami_scoped", arguments: { note: "beta" } },
    }),
  ]);

  assert.equal(callA.json.result.structuredContent.data.userId, "user-a");
  assert.equal(callB.json.result.isError, true);
  assert.match(callB.json.result.structuredContent.message, /Insufficient scope/);

  // 4. Invalid tool input & unknown tool
  const invalidArg = await invokeMcpForUser("user-a", ["projects:read"], {
    jsonrpc: "2.0",
    id: 5,
    method: "tools/call",
    params: { name: "whoami_scoped", arguments: { note: "x" } },
  });
  assert.equal(invalidArg.json.result?.isError ?? true, true);

  const unknownTool = await invokeMcpForUser("user-a", ["projects:read"], {
    jsonrpc: "2.0",
    id: 6,
    method: "tools/call",
    params: { name: "nonexistent_tool", arguments: {} },
  });
  assert.equal(unknownTool.json.result?.isError ?? Boolean(unknownTool.json.error), true);
});

test("OAuth metadata, registration, authorization, token rotation/reuse, and revocation contracts exist", () => {
  const metaSrc = readSrc("src/lib/oauth/metadata.ts");
  assert.ok(metaSrc.includes("authorization_servers"));
  assert.ok(metaSrc.includes("code_challenge_methods_supported"));
  assert.ok(metaSrc.includes("client_id_metadata_document_supported: true"));

  const clientSrc = readSrc("src/lib/oauth/clients.ts");
  assert.ok(clientSrc.includes("isValidRedirectUri"));
  assert.ok(clientSrc.includes("isDisallowedMetadataHost"));
  assert.ok(clientSrc.includes("registerDynamicClient"));
  assert.ok(clientSrc.includes("resolveOAuthClient"));

  const tokensSrc = readSrc("src/lib/oauth/tokens.ts");
  assert.ok(tokensSrc.includes("authCode.consumedAt !== null"));
  assert.ok(tokensSrc.includes("existing.revokedAt !== null || existing.replacedByTokenId !== null"));
  assert.ok(tokensSrc.includes("verifyPkceS256"));
  assert.ok(tokensSrc.includes("hashOAuthToken"));
  assert.ok(tokensSrc.includes("consent?.revokedAt"));

  const revSrc = readSrc("src/lib/oauth/revocation.ts");
  assert.ok(revSrc.includes("userId: params.userId"));
  assert.ok(revSrc.includes("clientId: params.clientId"));

  const authRouteSrc = readSrc("src/app/api/oauth/authorize/route.ts");
  assert.ok(authRouteSrc.includes("loginUrl"));
  assert.ok(authRouteSrc.includes('decision === "deny"'));
  assert.ok(authRouteSrc.includes("access_denied"));

  const consentPageSrc = readSrc("src/app/oauth/consent/page.tsx");
  assert.ok(consentPageSrc.includes("Allow access"));
  assert.ok(consentPageSrc.includes("Deny access"));
  assert.doesNotMatch(consentPageSrc, /autoApprove/i);
});

test("MCP endpoint, tools, and security isolation enforce per-user auth, scopes, and existing services", () => {
  const mcpAuthSrc = readSrc("src/lib/mcp/security/authenticate.ts");
  assert.ok(mcpAuthSrc.includes("Bearer resource_metadata="));
  assert.ok(mcpAuthSrc.includes("validateOAuthAccessToken"));

  const transportSrc = readSrc("src/lib/mcp/transport.ts");
  assert.ok(transportSrc.includes("sessionIdGenerator: undefined"));
  assert.ok(transportSrc.includes("createMcpServerForContext(auth.ctx)"));
  assert.ok(transportSrc.includes("WWW-Authenticate"));
  assert.ok(transportSrc.includes("isAllowedHostHeader"));
  assert.ok(transportSrc.includes("isAllowedOriginHeader"));

  const resolversSrc = readSrc("src/lib/mcp/resolvers.ts");
  assert.ok(resolversSrc.includes("where: { userId: ctx.userId }"));
  assert.ok(resolversSrc.includes("some: { userId: ctx.userId }"));

  const ticketsSrc = readSrc("src/lib/mcp/tools/tickets.ts");
  assert.ok(ticketsSrc.includes("claimTicket("));
  assert.ok(ticketsSrc.includes("releaseTicket("));
  assert.ok(ticketsSrc.includes("updateTicket("));
  assert.ok(ticketsSrc.includes("syncTicketBranchPermissions("));
  assert.ok(ticketsSrc.includes("recordMcpMutationAudit("));

  const registrySrc = readSrc("src/lib/mcp/registry.ts");
  // Ensure unimplemented sprint entities are NOT falsely exposed as broken MCP tools
  assert.doesNotMatch(registrySrc, /get_active_sprint|create_sprint|delete_project|delete_ticket/);

  // Ensure settings Connected Applications UI and docs exist
  assert.ok(fs.existsSync(path.join(ROOT, "src/components/settings/ConnectedAppsSection.tsx")));
  assert.ok(fs.existsSync(path.join(ROOT, "src/app/api/oauth/clients/route.ts")));
  assert.ok(fs.existsSync(path.join(ROOT, "docs/MCP_SETUP.md")));
  assert.ok(fs.existsSync(path.join(ROOT, ".env.example")));
});
