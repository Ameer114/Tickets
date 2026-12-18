import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { OAUTH_CONFIG, matchesConfiguredResource } from "./config";
import { verifyPkceS256 } from "./pkce";
import { resolveOAuthClient, verifyClientSecret } from "./clients";
import { generateHighEntropySecret, hashOAuthToken } from "./storage";

export async function issueAuthorizationCode(params: {
  clientId: string;
  userId: string;
  redirectUri: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  scopes: string[];
  resource?: string | null;
  state?: string | null;
}) {
  const plainCode = generateHighEntropySecret("mcpac", 32);
  const codeHash = hashOAuthToken(plainCode);
  const expiresAt = new Date(Date.now() + OAUTH_CONFIG.authorizationCodeTtlMs);

  await prisma.oAuthAuthorizationCode.create({
    data: {
      codeHash,
      clientId: params.clientId,
      userId: params.userId,
      redirectUri: params.redirectUri,
      codeChallenge: params.codeChallenge,
      codeChallengeMethod: params.codeChallengeMethod,
      scopes: params.scopes,
      resource: params.resource || null,
      state: params.state || null,
      expiresAt,
    },
  });

  return plainCode;
}

export type TokenEndpointResult =
  | {
      ok: true;
      payload: {
        access_token: string;
        token_type: "Bearer";
        expires_in: number;
        scope: string;
        refresh_token?: string;
      };
    }
  | {
      ok: false;
      status: number;
      error: string;
      error_description: string;
    };

export async function exchangeAuthorizationCode(params: {
  code: string;
  redirectUri: string;
  clientId: string;
  clientSecret?: string | null;
  codeVerifier: string;
  resource?: string | null;
}): Promise<TokenEndpointResult> {
  const client = await resolveOAuthClient(params.clientId);
  if (!client) {
    return {
      ok: false,
      status: 401,
      error: "invalid_client",
      error_description: "Unknown or invalid OAuth client.",
    };
  }

  if (client.tokenEndpointAuthMethod !== "none") {
    if (!verifyClientSecret(client.clientSecretHash, params.clientSecret)) {
      return {
        ok: false,
        status: 401,
        error: "invalid_client",
        error_description: "Invalid client credentials.",
      };
    }
  }

  const codeHash = hashOAuthToken(params.code);
  const authCode = await prisma.oAuthAuthorizationCode.findUnique({
    where: { codeHash },
  });

  if (!authCode) {
    return {
      ok: false,
      status: 400,
      error: "invalid_grant",
      error_description: "Authorization code is invalid or expired.",
    };
  }

  // OAuth 2.1 Section 4.1.2: detect authorization code replay & revoke derived tokens
  if (authCode.consumedAt !== null) {
    await prisma.$transaction([
      prisma.oAuthAccessToken.updateMany({
        where: {
          userId: authCode.userId,
          clientId: authCode.clientId,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      }),
      prisma.oAuthRefreshToken.updateMany({
        where: {
          userId: authCode.userId,
          clientId: authCode.clientId,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      }),
    ]);
    return {
      ok: false,
      status: 400,
      error: "invalid_grant",
      error_description: "Authorization code has already been used.",
    };
  }

  const now = new Date();
  if (authCode.expiresAt <= now) {
    return {
      ok: false,
      status: 400,
      error: "invalid_grant",
      error_description: "Authorization code has expired.",
    };
  }

  if (authCode.clientId !== params.clientId) {
    return {
      ok: false,
      status: 400,
      error: "invalid_grant",
      error_description: "Authorization code does not belong to this client.",
    };
  }

  if (authCode.redirectUri !== params.redirectUri) {
    return {
      ok: false,
      status: 400,
      error: "invalid_grant",
      error_description: "redirect_uri mismatch.",
    };
  }

  if (authCode.codeChallengeMethod !== "S256") {
    return {
      ok: false,
      status: 400,
      error: "invalid_grant",
      error_description: "Unsupported PKCE challenge method.",
    };
  }

  if (!verifyPkceS256(params.codeVerifier, authCode.codeChallenge)) {
    return {
      ok: false,
      status: 400,
      error: "invalid_grant",
      error_description: "PKCE code_verifier verification failed.",
    };
  }

  if (
    params.resource &&
    authCode.resource &&
    params.resource.replace(/\/+$/, "") !== authCode.resource.replace(/\/+$/, "")
  ) {
    return {
      ok: false,
      status: 400,
      error: "invalid_target",
      error_description: "Requested resource does not match authorization grant.",
    };
  }

  // Atomic single-use claim of authorization code
  const consumed = await prisma.oAuthAuthorizationCode.updateMany({
    where: {
      id: authCode.id,
      consumedAt: null,
      expiresAt: { gt: now },
    },
    data: { consumedAt: now },
  });

  if (consumed.count === 0) {
    return {
      ok: false,
      status: 400,
      error: "invalid_grant",
      error_description: "Authorization code could not be redeemed.",
    };
  }

  const plainAccess = generateHighEntropySecret("mcpat", 32);
  const accessHash = hashOAuthToken(plainAccess);
  const accessExpiresAt = new Date(
    Date.now() + OAUTH_CONFIG.accessTokenTtlSeconds * 1000
  );

  const shouldIssueRefresh =
    authCode.scopes.includes("offline_access") ||
    client.grantTypes.includes("refresh_token");

  const plainRefresh = shouldIssueRefresh
    ? generateHighEntropySecret("mcprt", 32)
    : undefined;
  const refreshHash = plainRefresh ? hashOAuthToken(plainRefresh) : null;
  const refreshExpiresAt = new Date(Date.now() + OAUTH_CONFIG.refreshTokenTtlMs);
  const familyId = crypto.randomUUID();
  const targetResource = params.resource || authCode.resource || null;

  await prisma.$transaction(async (tx) => {
    await tx.oAuthAccessToken.create({
      data: {
        tokenHash: accessHash,
        userId: authCode.userId,
        clientId: authCode.clientId,
        scopes: authCode.scopes,
        resource: targetResource,
        expiresAt: accessExpiresAt,
      },
    });

    if (refreshHash) {
      await tx.oAuthRefreshToken.create({
        data: {
          tokenHash: refreshHash,
          familyId,
          userId: authCode.userId,
          clientId: authCode.clientId,
          scopes: authCode.scopes,
          resource: targetResource,
          expiresAt: refreshExpiresAt,
        },
      });
    }
  });

  return {
    ok: true,
    payload: {
      access_token: plainAccess,
      token_type: "Bearer",
      expires_in: OAUTH_CONFIG.accessTokenTtlSeconds,
      scope: authCode.scopes.join(" "),
      ...(plainRefresh ? { refresh_token: plainRefresh } : {}),
    },
  };
}

export async function rotateRefreshTokenGrant(params: {
  refreshToken: string;
  clientId: string;
  clientSecret?: string | null;
  scope?: string | null;
  resource?: string | null;
}): Promise<TokenEndpointResult> {
  const client = await resolveOAuthClient(params.clientId);
  if (!client) {
    return {
      ok: false,
      status: 401,
      error: "invalid_client",
      error_description: "Unknown or invalid OAuth client.",
    };
  }

  if (client.tokenEndpointAuthMethod !== "none") {
    if (!verifyClientSecret(client.clientSecretHash, params.clientSecret)) {
      return {
        ok: false,
        status: 401,
        error: "invalid_client",
        error_description: "Invalid client credentials.",
      };
    }
  }

  const tokenHash = hashOAuthToken(params.refreshToken);
  const existing = await prisma.oAuthRefreshToken.findUnique({
    where: { tokenHash },
  });

  if (!existing) {
    return {
      ok: false,
      status: 400,
      error: "invalid_grant",
      error_description: "Refresh token is invalid.",
    };
  }

  const now = new Date();

  // Refresh-token reuse detection: revoke entire token family + client access tokens
  if (existing.revokedAt !== null || existing.replacedByTokenId !== null) {
    await prisma.$transaction([
      prisma.oAuthRefreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: now },
      }),
      prisma.oAuthAccessToken.updateMany({
        where: {
          userId: existing.userId,
          clientId: existing.clientId,
          revokedAt: null,
        },
        data: { revokedAt: now },
      }),
    ]);

    return {
      ok: false,
      status: 400,
      error: "invalid_grant",
      error_description:
        "Refresh token reuse detected. Authorization session revoked for security.",
    };
  }

  if (existing.expiresAt <= now) {
    return {
      ok: false,
      status: 400,
      error: "invalid_grant",
      error_description: "Refresh token has expired.",
    };
  }

  if (existing.clientId !== params.clientId) {
    return {
      ok: false,
      status: 400,
      error: "invalid_grant",
      error_description: "Refresh token does not belong to this client.",
    };
  }

  // Ensure user's consent for this client was not revoked
  const consent = await prisma.oAuthConsent.findUnique({
    where: {
      userId_clientId: {
        userId: existing.userId,
        clientId: existing.clientId,
      },
    },
    select: { revokedAt: true },
  });
  if (consent?.revokedAt) {
    return {
      ok: false,
      status: 400,
      error: "invalid_grant",
      error_description: "User revoked access for this application.",
    };
  }

  let effectiveScopes = existing.scopes;
  if (params.scope?.trim()) {
    const requested = params.scope.trim().split(/\s+/);
    const grantedSet = new Set(existing.scopes);
    if (!requested.every((s) => grantedSet.has(s))) {
      return {
        ok: false,
        status: 400,
        error: "invalid_scope",
        error_description: "Requested scope exceeds original grant.",
      };
    }
    effectiveScopes = Array.from(new Set(requested));
  }

  const plainAccess = generateHighEntropySecret("mcpat", 32);
  const accessHash = hashOAuthToken(plainAccess);
  const accessExpiresAt = new Date(
    Date.now() + OAUTH_CONFIG.accessTokenTtlSeconds * 1000
  );

  const plainNextRefresh = generateHighEntropySecret("mcprt", 32);
  const nextRefreshHash = hashOAuthToken(plainNextRefresh);
  const refreshExpiresAt = new Date(Date.now() + OAUTH_CONFIG.refreshTokenTtlMs);
  const nextRefreshId = crypto.randomUUID();
  const targetResource = params.resource || existing.resource || null;

  const rotated = await prisma.$transaction(async (tx) => {
    const claimed = await tx.oAuthRefreshToken.updateMany({
      where: {
        id: existing.id,
        revokedAt: null,
        replacedByTokenId: null,
        expiresAt: { gt: now },
      },
      data: {
        revokedAt: now,
        replacedByTokenId: nextRefreshId,
      },
    });

    if (claimed.count === 0) return false;

    await tx.oAuthRefreshToken.create({
      data: {
        id: nextRefreshId,
        tokenHash: nextRefreshHash,
        familyId: existing.familyId,
        userId: existing.userId,
        clientId: existing.clientId,
        scopes: effectiveScopes,
        resource: targetResource,
        expiresAt: refreshExpiresAt,
      },
    });

    await tx.oAuthAccessToken.create({
      data: {
        tokenHash: accessHash,
        userId: existing.userId,
        clientId: existing.clientId,
        scopes: effectiveScopes,
        resource: targetResource,
        expiresAt: accessExpiresAt,
      },
    });

    return true;
  });

  if (!rotated) {
    return {
      ok: false,
      status: 400,
      error: "invalid_grant",
      error_description: "Refresh token was concurrently rotated.",
    };
  }

  return {
    ok: true,
    payload: {
      access_token: plainAccess,
      token_type: "Bearer",
      expires_in: OAUTH_CONFIG.accessTokenTtlSeconds,
      scope: effectiveScopes.join(" "),
      refresh_token: plainNextRefresh,
    },
  };
}

export async function validateOAuthAccessToken(
  bearerToken: string,
  request?: Request
) {
  const clean = bearerToken.trim();
  if (!clean) {
    return { ok: false as const, error: "missing_token" };
  }

  const tokenHash = hashOAuthToken(clean);
  const record = await prisma.oAuthAccessToken.findUnique({
    where: { tokenHash },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          globalRole: true,
        },
      },
      client: {
        select: {
          clientId: true,
          clientName: true,
        },
      },
    },
  });

  const now = new Date();
  if (!record || record.revokedAt !== null || record.expiresAt <= now) {
    return { ok: false as const, error: "invalid_or_expired_token" };
  }

  // RFC 8707 audience/resource binding check when token specifies a resource
  if (record.resource && !matchesConfiguredResource(record.resource, request)) {
    return { ok: false as const, error: "invalid_audience" };
  }

  // Verify consent remains active
  const consent = await prisma.oAuthConsent.findUnique({
    where: {
      userId_clientId: {
        userId: record.userId,
        clientId: record.clientId,
      },
    },
    select: { revokedAt: true },
  });
  if (consent?.revokedAt) {
    return { ok: false as const, error: "consent_revoked" };
  }

  // Update lastUsedAt without blocking caller cleanly
  await prisma.oAuthAccessToken
    .update({
      where: { id: record.id },
      data: { lastUsedAt: now },
    })
    .catch(() => {});

  return {
    ok: true as const,
    tokenId: record.id,
    token: clean,
    userId: record.user.id,
    user: record.user,
    clientId: record.client.clientId,
    clientName: record.client.clientName,
    scopes: record.scopes,
    resource: record.resource,
    expiresAtSeconds: Math.floor(record.expiresAt.getTime() / 1000),
  };
}
