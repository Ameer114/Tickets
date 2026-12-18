import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { NextResponse } from "next/server";
import { isMcpEnabled, resolvePublicOrigin } from "@/lib/oauth/config";
import { toSdkAuthInfo } from "./context";
import { authenticateMcpRequest } from "./security/authenticate";
import { createMcpServerForContext } from "./server";

export const MCP_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Accept, Mcp-Session-Id, Last-Event-Id, MCP-Protocol-Version",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, WWW-Authenticate",
  "Cache-Control": "no-store",
};

function withCorsHeaders(response: Response, extra?: Record<string, string>) {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(MCP_CORS_HEADERS)) {
    headers.set(k, v);
  }
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      headers.set(k, v);
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function isAllowedOriginHeader(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") return true; // Non-browser server-to-server MCP client

  // When authenticating strictly via explicit Bearer token (no ambient cookies),
  // allow HTTPS origins cleanly while preserving localhost anti-DNS-rebinding protection.
  if (request.headers.get("authorization")?.startsWith("Bearer ")) {
    try {
      const parsed = new URL(origin);
      if (parsed.protocol === "https:") return true;
    } catch {
      return false;
    }
  }

  try {
    const parsed = new URL(origin);
    const configuredOrigin = resolvePublicOrigin(request);
    if (parsed.origin === configuredOrigin) return true;

    if (
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "[::1]"
    ) {
      return true;
    }

    if (
      parsed.protocol === "https:" &&
      (parsed.hostname === "claude.ai" ||
        parsed.hostname.endsWith(".claude.ai") ||
        parsed.hostname === "claude.com" ||
        parsed.hostname.endsWith(".claude.com") ||
        parsed.hostname === "anthropic.com" ||
        parsed.hostname.endsWith(".anthropic.com"))
    ) {
      return true;
    }

    const extraAllowed = process.env.MCP_ALLOWED_ORIGINS?.split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (extraAllowed && extraAllowed.includes(parsed.origin)) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

function isAllowedHostHeader(request: Request): boolean {
  const hostHeader = request.headers.get("host");
  if (!hostHeader) return true;

  const bareHost = hostHeader.split(":")[0]?.toLowerCase() ?? "";
  if (
    bareHost === "localhost" ||
    bareHost === "127.0.0.1" ||
    bareHost === "[::1]" ||
    bareHost === "::1"
  ) {
    return true;
  }

  try {
    const publicHost = new URL(resolvePublicOrigin(request)).hostname.toLowerCase();
    if (bareHost === publicHost) return true;
  } catch {
    // Ignore parse error
  }

  const trustedHost = process.env.MCP_TRUSTED_PROXY_HOST?.trim().toLowerCase();
  if (trustedHost && hostHeader.toLowerCase() === trustedHost) {
    return true;
  }

  // In hosted production deployments (Vercel/Neon/Cloudflare), Host is verified at TLS edge
  if (process.env.NODE_ENV === "production" && !process.env.MCP_STRICT_HOST) {
    return true;
  }

  return false;
}

export async function handleMcpHttpRequest(request: Request): Promise<Response> {
  const reqHost = request.headers.get("host") || "-";
  const reqOrigin = request.headers.get("origin") || "-";
  const reqAccept = request.headers.get("accept") || "-";
  const hasBearer = Boolean(
    request.headers.get("authorization")?.startsWith("Bearer ")
  );

  if (!isMcpEnabled()) {
    console.info(`[MCP] 503 disabled host=${reqHost}`);
    return NextResponse.json(
      { error: "service_unavailable", message: "MCP server is currently disabled." },
      { status: 503, headers: MCP_CORS_HEADERS }
    );
  }

  if (!isAllowedHostHeader(request) || !isAllowedOriginHeader(request)) {
    console.warn(`[MCP] 403 forbidden_origin method=${request.method} host=${reqHost} origin=${reqOrigin}`);
    return NextResponse.json(
      {
        error: "forbidden_origin",
        message: "Host or Origin header rejected by MCP security policy.",
      },
      { status: 403, headers: MCP_CORS_HEADERS }
    );
  }

  const auth = await authenticateMcpRequest(request);
  if (!auth.ok) {
    console.info(`[MCP] 401 auth_failed method=${request.method} host=${reqHost} origin=${reqOrigin} hasBearer=${hasBearer} reason=${auth.errorDescription}`);
    return NextResponse.json(
      {
        error: auth.error,
        error_description: auth.errorDescription,
      },
      {
        status: 401,
        headers: {
          ...MCP_CORS_HEADERS,
          "WWW-Authenticate": auth.wwwAuthenticate,
        },
      }
    );
  }

  // Stateless Streamable HTTP transport returns 405 for unsolicited GET SSE streams
  if (request.method === "GET") {
    console.info(`[MCP] 405 GET stateless user=${auth.ctx.userId} client=${auth.ctx.clientName}`);
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        error: {
          code: -32000,
          message:
            "Stateless MCP endpoint expects Streamable HTTP POST requests. SSE notification streams are not opened on GET.",
        },
        id: null,
      },
      {
        status: 405,
        headers: {
          ...MCP_CORS_HEADERS,
          Allow: "POST, OPTIONS",
        },
      }
    );
  }

  if (request.method !== "POST" && request.method !== "DELETE") {
    return NextResponse.json(
      { error: "method_not_allowed", message: "Unsupported HTTP method." },
      {
        status: 405,
        headers: { ...MCP_CORS_HEADERS, Allow: "POST, OPTIONS" },
      }
    );
  }

  const server = createMcpServerForContext(auth.ctx);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // Stateless per-request user isolation
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    const sdkAuthInfo = toSdkAuthInfo(
      auth.ctx,
      auth.token,
      auth.expiresAtSeconds
    );
    const response = await transport.handleRequest(request, {
      authInfo: sdkAuthInfo,
    });
    console.info(`[MCP] ${request.method} -> ${response.status} user=${auth.ctx.userId} client=${auth.ctx.clientName} accept=${reqAccept}`);
    return withCorsHeaders(response);
  } catch (err) {
    console.error(
      `MCP request error [correlationId=${auth.ctx.correlationId}]:`,
      err instanceof Error ? err.message : "Unexpected error"
    );
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        error: {
          code: -32603,
          message: "Internal MCP server error.",
        },
        id: null,
      },
      { status: 500, headers: MCP_CORS_HEADERS }
    );
  } finally {
    await server.close().catch(() => {});
    await transport.close().catch(() => {});
  }
}
