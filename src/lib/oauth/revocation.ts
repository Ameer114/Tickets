import { prisma } from "@/lib/prisma";
import { hashOAuthToken } from "./storage";

export async function revokeTokenByValue(params: {
  token: string;
  tokenTypeHint?: "access_token" | "refresh_token" | string | null;
  clientId?: string | null;
}) {
  const tokenHash = hashOAuthToken(params.token);
  const now = new Date();
  const clientFilter = params.clientId ? { clientId: params.clientId } : {};

  if (params.tokenTypeHint !== "refresh_token") {
    const access = await prisma.oAuthAccessToken.findFirst({
      where: { tokenHash, ...clientFilter },
      select: { id: true, revokedAt: true },
    });
    if (access) {
      if (!access.revokedAt) {
        await prisma.oAuthAccessToken.update({
          where: { id: access.id },
          data: { revokedAt: now },
        });
      }
      return { revoked: true };
    }
  }

  const refresh = await prisma.oAuthRefreshToken.findFirst({
    where: { tokenHash, ...clientFilter },
    select: { id: true, familyId: true, userId: true, clientId: true },
  });

  if (refresh) {
    await prisma.$transaction([
      prisma.oAuthRefreshToken.updateMany({
        where: { familyId: refresh.familyId, revokedAt: null },
        data: { revokedAt: now },
      }),
      prisma.oAuthAccessToken.updateMany({
        where: {
          userId: refresh.userId,
          clientId: refresh.clientId,
          revokedAt: null,
        },
        data: { revokedAt: now },
      }),
    ]);
    return { revoked: true };
  }

  // RFC 7009: invalid tokens still return 200 OK
  return { revoked: false };
}

export async function revokeConnectedAppForUser(params: {
  userId: string;
  clientId: string;
}) {
  const now = new Date();
  const [consentRes, accessRes, refreshRes, codeRes] = await prisma.$transaction([
    prisma.oAuthConsent.updateMany({
      where: {
        userId: params.userId,
        clientId: params.clientId,
        revokedAt: null,
      },
      data: { revokedAt: now },
    }),
    prisma.oAuthAccessToken.updateMany({
      where: {
        userId: params.userId,
        clientId: params.clientId,
        revokedAt: null,
      },
      data: { revokedAt: now },
    }),
    prisma.oAuthRefreshToken.updateMany({
      where: {
        userId: params.userId,
        clientId: params.clientId,
        revokedAt: null,
      },
      data: { revokedAt: now },
    }),
    prisma.oAuthAuthorizationCode.updateMany({
      where: {
        userId: params.userId,
        clientId: params.clientId,
        consumedAt: null,
      },
      data: { consumedAt: now },
    }),
  ]);

  return {
    revoked:
      consentRes.count > 0 ||
      accessRes.count > 0 ||
      refreshRes.count > 0 ||
      codeRes.count > 0,
    revokedAccessTokens: accessRes.count,
    revokedRefreshTokens: refreshRes.count,
  };
}
