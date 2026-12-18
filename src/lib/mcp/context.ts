import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";

export type McpGlobalRole = "USER" | "TEACHER" | "PLATFORM_ADMIN";

export type McpContext = {
  userId: string;
  userName: string | null;
  userEmail: string | null;
  globalRole: McpGlobalRole;
  scopes: string[];
  clientId: string;
  clientName: string;
  tokenId: string;
  resource: string | null;
  correlationId: string;
};

export function toSdkAuthInfo(
  ctx: McpContext,
  token: string,
  expiresAtSeconds?: number
): AuthInfo {
  return {
    token,
    clientId: ctx.clientId,
    scopes: ctx.scopes,
    expiresAt: expiresAtSeconds,
    resource: ctx.resource ? new URL(ctx.resource) : undefined,
    extra: {
      userId: ctx.userId,
      globalRole: ctx.globalRole,
      tokenId: ctx.tokenId,
      correlationId: ctx.correlationId,
    },
  };
}
