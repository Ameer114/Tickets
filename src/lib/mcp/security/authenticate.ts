import crypto from "node:crypto";
import { resolvePublicOrigin } from "@/lib/oauth/config";
import { validateOAuthAccessToken } from "@/lib/oauth/tokens";
import type { McpContext } from "../context";

export type McpAuthResult =
  | {
      ok: true;
      ctx: McpContext;
      token: string;
      expiresAtSeconds: number;
    }
  | {
      ok: false;
      status: 401;
      error: string;
      errorDescription: string;
      wwwAuthenticate: string;
    };

export async function authenticateMcpRequest(
  request: Request
): Promise<McpAuthResult> {
  const origin = resolvePublicOrigin(request);
  const resourceMetadataUrl = `${origin}/.well-known/oauth-protected-resource`;
  const authHeader = request.headers.get("authorization");

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    const desc = "Authentication required. Please connect your account.";
    return {
      ok: false,
      status: 401,
      error: "invalid_token",
      errorDescription: desc,
      wwwAuthenticate: `Bearer resource_metadata="${resourceMetadataUrl}", error="invalid_token", error_description="${desc}"`,
    };
  }

  const bearerToken = authHeader.slice(7).trim();
  const validated = await validateOAuthAccessToken(bearerToken, request);
  if (!validated.ok) {
    const desc =
      validated.error === "invalid_audience"
        ? "Access token audience does not match this MCP server."
        : validated.error === "consent_revoked"
          ? "Application authorization was revoked by the user."
          : "Access token is invalid, expired, or revoked.";
    return {
      ok: false,
      status: 401,
      error: "invalid_token",
      errorDescription: desc,
      wwwAuthenticate: `Bearer resource_metadata="${resourceMetadataUrl}", error="invalid_token", error_description="${desc}"`,
    };
  }

  return {
    ok: true,
    token: validated.token,
    expiresAtSeconds: validated.expiresAtSeconds,
    ctx: {
      userId: validated.userId,
      userName: validated.user.name,
      userEmail: validated.user.email,
      globalRole: validated.user.globalRole,
      scopes: validated.scopes,
      clientId: validated.clientId,
      clientName: validated.clientName,
      tokenId: validated.tokenId,
      resource: validated.resource,
      correlationId: crypto.randomUUID(),
    },
  };
}
