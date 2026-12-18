export const OAUTH_CONFIG = {
  authorizationCodeTtlMs: 5 * 60 * 1000, // 5 minutes
  accessTokenTtlSeconds: 60 * 60, // 1 hour
  refreshTokenTtlMs: 30 * 24 * 60 * 60 * 1000, // 30 days
} as const;

export function isMcpEnabled(): boolean {
  const raw = process.env.MCP_ENABLED;
  if (raw === undefined || raw.trim() === "") return true;
  return raw.trim().toLowerCase() === "true";
}

export function getMcpServerName(): string {
  return process.env.MCP_SERVER_NAME?.trim() || "TrackFlow Project Management MCP";
}

function normalizeUrlOrigin(raw?: string | null): string | null {
  if (!raw?.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function resolvePublicOrigin(request?: Request): string {
  // Explicit configured public URLs always take strict precedence to prevent header spoofing.
  const explicitIssuer = normalizeUrlOrigin(process.env.OAUTH_ISSUER_URL);
  if (explicitIssuer) return explicitIssuer;

  const explicitMcp = normalizeUrlOrigin(process.env.MCP_SERVER_URL);
  if (explicitMcp) return explicitMcp;

  if (request) {
    try {
      const reqUrl = new URL(request.url);
      if (
        reqUrl.hostname === "localhost" ||
        reqUrl.hostname === "127.0.0.1"
      ) {
        return reqUrl.origin;
      }
      // Only honor forwarded headers when an explicit trusted proxy host allowlist matches
      const trustedHost = process.env.MCP_TRUSTED_PROXY_HOST?.trim().toLowerCase();
      const fwdHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
      const fwdProto =
        request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
      if (
        trustedHost &&
        fwdHost &&
        fwdHost.toLowerCase() === trustedHost &&
        (fwdProto === "https" || fwdProto === "http")
      ) {
        return `${fwdProto}://${fwdHost}`;
      }
      if (reqUrl.protocol === "https:") {
        return reqUrl.origin;
      }
    } catch {
      // Fallback safely below
    }
  }

  return "http://localhost:3000";
}

export function getOAuthIssuer(request?: Request): string {
  return resolvePublicOrigin(request);
}

export function getMcpResourceUrl(request?: Request): string {
  const explicitMcp = process.env.MCP_SERVER_URL?.trim();
  if (explicitMcp) {
    try {
      const parsed = new URL(explicitMcp);
      return `${parsed.origin}${parsed.pathname === "/" ? "/api/mcp" : parsed.pathname.replace(/\/+$/, "")}`;
    } catch {
      // Fallback below
    }
  }
  return `${resolvePublicOrigin(request)}/api/mcp`;
}

export function matchesConfiguredResource(
  requestedResource: string | null | undefined,
  request?: Request
): boolean {
  if (!requestedResource?.trim()) return true;
  try {
    const cleanReq = new URL(requestedResource.trim());
    cleanReq.hash = "";
    const canonicalMcp = new URL(getMcpResourceUrl(request));
    canonicalMcp.hash = "";
    const reqNormalized = `${cleanReq.origin}${cleanReq.pathname.replace(/\/+$/, "")}`;
    const mcpNormalized = `${canonicalMcp.origin}${canonicalMcp.pathname.replace(/\/+$/, "")}`;
    return reqNormalized === mcpNormalized;
  } catch {
    return false;
  }
}

export function sanitizeInternalReturnTo(value: string | null | undefined): string {
  if (!value) return "/";
  const trimmed = value.trim();
  // Must be a relative internal path starting with single '/' (prevent '//evil.com' open redirects)
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return "/";
  }
  return trimmed;
}
