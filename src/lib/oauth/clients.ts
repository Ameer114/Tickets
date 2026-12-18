import crypto from "node:crypto";
import net from "node:net";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { ALL_MCP_SCOPES, DEFAULT_MCP_SCOPES, isSupportedScope } from "../mcp/security/scopes";
import { generateHighEntropySecret, hashOAuthToken } from "./storage";

export function isValidRedirectUri(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.hash) return false;
    if (u.protocol === "https:") return true;
    if (
      u.protocol === "http:" &&
      (u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isDisallowedMetadataHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === "localhost" ||
    lower === "::1" ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal")
  ) {
    return true;
  }
  const ipVer = net.isIP(lower);
  if (ipVer === 4) {
    const [a, b] = lower.split(".").map(Number);
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  }
  if (ipVer === 6 && (lower.startsWith("fe80") || lower.startsWith("fc") || lower.startsWith("fd") || lower === "::1")) {
    return true;
  }
  return false;
}

export function isCimdClientId(clientId: string): boolean {
  try {
    const u = new URL(clientId);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.hash &&
      !isDisallowedMetadataHost(u.hostname)
    );
  } catch {
    return false;
  }
}

const dcrSchema = z.object({
  client_name: z.string().trim().min(1).max(120).default("MCP OAuth Client"),
  client_uri: z.string().url().optional(),
  redirect_uris: z.array(z.string().min(1)).min(1).max(10),
  grant_types: z
    .array(z.enum(["authorization_code", "refresh_token"]))
    .optional(),
  response_types: z.array(z.enum(["code"])).optional(),
  token_endpoint_auth_method: z
    .enum(["none", "client_secret_post", "client_secret_basic"])
    .optional(),
  scope: z.string().optional(),
});

export async function registerDynamicClient(rawBody: unknown) {
  const parsed = dcrSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      error: "invalid_client_metadata",
      description: parsed.error.issues.map((i) => i.message).join("; "),
    };
  }

  for (const uri of parsed.data.redirect_uris) {
    if (!isValidRedirectUri(uri)) {
      return {
        error: "invalid_redirect_uri",
        description: `Redirect URI "${uri}" must use https:// (or http://localhost for local development) without URL fragments.`,
      };
    }
  }

  const requestedScopes = parsed.data.scope
    ? parsed.data.scope
        .split(/\s+/)
        .map((s) => s.trim())
        .filter(isSupportedScope)
    : [...ALL_MCP_SCOPES];

  const authMethod = parsed.data.token_endpoint_auth_method ?? "none";
  const grantTypes = parsed.data.grant_types?.length
    ? parsed.data.grant_types
    : ["authorization_code", "refresh_token"];
  const responseTypes = parsed.data.response_types?.length
    ? parsed.data.response_types
    : ["code"];

  const clientId = generateHighEntropySecret("mcpcli", 16);
  const plainSecret =
    authMethod === "none" ? undefined : generateHighEntropySecret("mcpsec", 24);
  const secretHash = plainSecret ? hashOAuthToken(plainSecret) : null;

  const created = await prisma.oAuthClient.create({
    data: {
      clientId,
      clientSecretHash: secretHash,
      clientName: parsed.data.client_name,
      clientUri: parsed.data.client_uri ?? null,
      redirectUris: parsed.data.redirect_uris,
      grantTypes,
      responseTypes,
      tokenEndpointAuthMethod: authMethod,
      scopes: requestedScopes.length > 0 ? requestedScopes : [...DEFAULT_MCP_SCOPES],
      isCimd: false,
      metadataJson: parsed.data as unknown as Prisma.InputJsonValue,
    },
  });

  return {
    client: {
      client_id: created.clientId,
      ...(plainSecret ? { client_secret: plainSecret } : {}),
      client_id_issued_at: Math.floor(created.createdAt.getTime() / 1000),
      client_secret_expires_at: plainSecret ? 0 : undefined,
      client_name: created.clientName,
      client_uri: created.clientUri ?? undefined,
      redirect_uris: created.redirectUris,
      grant_types: created.grantTypes,
      response_types: created.responseTypes,
      token_endpoint_auth_method: created.tokenEndpointAuthMethod,
      scope: created.scopes.join(" "),
    },
  };
}

const cimdDocSchema = z.object({
  client_id: z.string().min(1),
  client_name: z.string().trim().min(1).max(120).optional(),
  client_uri: z.string().url().optional(),
  redirect_uris: z.array(z.string().min(1)).min(1).max(20),
  token_endpoint_auth_method: z.literal("none").optional(),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
  scope: z.string().optional(),
});

export async function resolveOAuthClient(clientId: string) {
  const clean = clientId.trim();
  if (!clean) return null;

  const existing = await prisma.oAuthClient.findUnique({
    where: { clientId: clean },
  });

  if (existing && !existing.isCimd) {
    return existing;
  }

  // Revalidate CIMD if cached more than 1 hour ago or missing
  const oneHourMs = 60 * 60 * 1000;
  if (
    existing &&
    existing.isCimd &&
    Date.now() - existing.updatedAt.getTime() < oneHourMs
  ) {
    return existing;
  }

  if (!isCimdClientId(clean)) {
    return existing ?? null;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(clean, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (!res.ok) return existing ?? null;
    const json = await res.json().catch(() => null);
    const parsed = cimdDocSchema.safeParse(json);
    if (!parsed.success || parsed.data.client_id !== clean) {
      return null;
    }
    if (!parsed.data.redirect_uris.every(isValidRedirectUri)) {
      return null;
    }

    const scopes = parsed.data.scope
      ? parsed.data.scope
          .split(/\s+/)
          .map((s) => s.trim())
          .filter(isSupportedScope)
      : [...ALL_MCP_SCOPES];

    return await prisma.oAuthClient.upsert({
      where: { clientId: clean },
      create: {
        clientId: clean,
        clientName: parsed.data.client_name || new URL(clean).hostname,
        clientUri: parsed.data.client_uri ?? null,
        redirectUris: parsed.data.redirect_uris,
        grantTypes: ["authorization_code", "refresh_token"],
        responseTypes: ["code"],
        tokenEndpointAuthMethod: "none",
        scopes: scopes.length > 0 ? scopes : [...ALL_MCP_SCOPES],
        isCimd: true,
        metadataJson: parsed.data as unknown as Prisma.InputJsonValue,
      },
      update: {
        clientName: parsed.data.client_name || new URL(clean).hostname,
        clientUri: parsed.data.client_uri ?? null,
        redirectUris: parsed.data.redirect_uris,
        scopes: scopes.length > 0 ? scopes : [...ALL_MCP_SCOPES],
        metadataJson: parsed.data as unknown as Prisma.InputJsonValue,
      },
    });
  } catch {
    return existing ?? null;
  }
}

export function verifyClientSecret(
  storedHash: string | null,
  presentedSecret: string | null | undefined
): boolean {
  if (!storedHash) return true;
  if (!presentedSecret) return false;
  const computed = hashOAuthToken(presentedSecret);
  const a = Buffer.from(storedHash, "hex");
  const b = Buffer.from(computed, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
