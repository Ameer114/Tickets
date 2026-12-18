import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";

export function hashOAuthToken(plaintext: string): string {
  return crypto.createHash("sha256").update(plaintext, "utf8").digest("hex");
}

export function generateHighEntropySecret(prefix: string, bytes = 32): string {
  return `${prefix}_${crypto.randomBytes(bytes).toString("base64url")}`;
}

export async function findClientById(clientId: string) {
  return prisma.oAuthClient.findUnique({
    where: { clientId },
  });
}

export async function upsertUserConsent(params: {
  userId: string;
  clientId: string;
  scopes: string[];
}) {
  return prisma.oAuthConsent.upsert({
    where: {
      userId_clientId: {
        userId: params.userId,
        clientId: params.clientId,
      },
    },
    create: {
      userId: params.userId,
      clientId: params.clientId,
      scopes: params.scopes,
      grantedAt: new Date(),
      revokedAt: null,
    },
    update: {
      scopes: params.scopes,
      grantedAt: new Date(),
      revokedAt: null,
    },
  });
}

export async function listUserConnectedApps(userId: string) {
  const consents = await prisma.oAuthConsent.findMany({
    where: {
      userId,
      revokedAt: null,
    },
    include: {
      client: {
        select: {
          clientId: true,
          clientName: true,
          clientUri: true,
          isCimd: true,
        },
      },
    },
    orderBy: [{ grantedAt: "desc" }],
  });

  const now = new Date();
  const activeTokens = await prisma.oAuthAccessToken.findMany({
    where: {
      userId,
      revokedAt: null,
    },
    select: {
      clientId: true,
      lastUsedAt: true,
      expiresAt: true,
    },
    orderBy: [{ lastUsedAt: "desc" }],
  });

  const activeRefreshCounts = await prisma.oAuthRefreshToken.groupBy({
    by: ["clientId"],
    where: {
      userId,
      revokedAt: null,
      expiresAt: { gt: now },
    },
    _count: { id: true },
  });

  const refreshMap = new Map(
    activeRefreshCounts.map((r) => [r.clientId, r._count.id])
  );

  return consents.map((c) => {
    const clientTokens = activeTokens.filter((t) => t.clientId === c.clientId);
    const lastUsedAt =
      clientTokens.find((t) => t.lastUsedAt)?.lastUsedAt?.toISOString() ?? null;
    const hasActiveAccess = clientTokens.some((t) => t.expiresAt > now);
    const hasActiveRefresh = (refreshMap.get(c.clientId) ?? 0) > 0;

    return {
      clientId: c.clientId,
      clientName: c.client.clientName,
      clientUri: c.client.clientUri,
      isCimd: c.client.isCimd,
      scopes: c.scopes,
      grantedAt: c.grantedAt.toISOString(),
      lastUsedAt,
      status: hasActiveAccess || hasActiveRefresh ? "ACTIVE" : "AUTHORIZED",
    };
  });
}
