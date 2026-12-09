import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import {
  getInstallationAccessToken,
  GitHubApiError,
  verifyGitHubAppAndInstallation,
  verifyPersonalGitHubToken,
} from "@/lib/github-client";

export const REQUIRED_GITHUB_APP_PERMISSIONS = [
  { scope: "Repository Administration", access: "Read & Write", reason: "Create org repositories, manage collaborators, and enforce branch rulesets" },
  { scope: "Repository Contents", access: "Read & Write", reason: "Inspect base branch SHA and create ticket branches" },
  { scope: "Repository Pull Requests", access: "Read", reason: "Synchronize pull requests and review states" },
  { scope: "Repository Metadata", access: "Read", reason: "Read repository metadata and branch info" },
  { scope: "Organization Members / Administration", access: "Read", reason: "Verify organization ownership and plan details" },
] as const;

export type SanitizedPlatformGitHubConfig = {
  configured: boolean;
  provider: "GITHUB";
  appId: string | null;
  appSlug: string | null;
  installationId: string | null;
  organization: string | null;
  hasPrivateKey: boolean;
  hasWebhookSecret: boolean;
  defaultVisibility: "private" | "public";
  allowVisibilityChoice: boolean;
  defaultBaseBranch: string;
  status: "CONNECTED" | "DISCONNECTED" | "EXPIRED" | "ERROR";
  lastVerifiedAt: string | null;
  lastError: string | null;
  oauthClientConfigured: boolean;
  oauthClientId: string | null;
  hasOAuthClientSecret: boolean;
  vapidPublicKey: string | null;
  hasVapidPrivateKey: boolean;
  vapidSubject: string;
  pushConfigured: boolean;
  requiredPermissions: typeof REQUIRED_GITHUB_APP_PERMISSIONS;
};

async function isPlatformAdmin(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { globalRole: true },
  });
  return user?.globalRole === "PLATFORM_ADMIN";
}

function sanitizeConfig(
  cfg: Awaited<ReturnType<typeof prisma.platformVcsConfig.findUnique>>
): SanitizedPlatformGitHubConfig {
  const oauthClientId =
    cfg?.oauthClientId || process.env.GITHUB_OAUTH_CLIENT_ID || null;
  const hasOAuthClientSecret = Boolean(
    cfg?.oauthClientSecretEncrypted || process.env.GITHUB_OAUTH_CLIENT_SECRET
  );
  const oauthClientConfigured = Boolean(oauthClientId && hasOAuthClientSecret);

  const vapidPublicKey =
    cfg?.vapidPublicKey || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || null;
  const hasVapidPrivateKey = Boolean(
    cfg?.vapidPrivateKeyEncrypted || process.env.VAPID_PRIVATE_KEY
  );
  const vapidSubject =
    cfg?.vapidSubject || process.env.VAPID_SUBJECT || "mailto:admin@localhost";
  const pushConfigured = Boolean(vapidPublicKey && hasVapidPrivateKey);

  if (!cfg) {
    return {
      configured: false,
      provider: "GITHUB",
      appId: null,
      appSlug: null,
      installationId: null,
      organization: null,
      hasPrivateKey: false,
      hasWebhookSecret: false,
      defaultVisibility: "private",
      allowVisibilityChoice: false,
      defaultBaseBranch: "main",
      status: "DISCONNECTED",
      lastVerifiedAt: null,
      lastError: null,
      oauthClientConfigured,
      oauthClientId,
      hasOAuthClientSecret,
      vapidPublicKey,
      hasVapidPrivateKey,
      vapidSubject,
      pushConfigured,
      requiredPermissions: REQUIRED_GITHUB_APP_PERMISSIONS,
    };
  }

  return {
    configured: Boolean(
      cfg.appId &&
        cfg.installationId &&
        cfg.organization &&
        cfg.privateKeyEncrypted
    ),
    provider: "GITHUB",
    appId: cfg.appId,
    appSlug: cfg.appSlug,
    installationId: cfg.installationId,
    organization: cfg.organization,
    hasPrivateKey: Boolean(cfg.privateKeyEncrypted),
    hasWebhookSecret: Boolean(cfg.webhookSecretEncrypted),
    defaultVisibility: cfg.defaultVisibility === "public" ? "public" : "private",
    allowVisibilityChoice: cfg.allowVisibilityChoice,
    defaultBaseBranch: cfg.defaultBaseBranch || "main",
    status: cfg.status,
    lastVerifiedAt: cfg.lastVerifiedAt ? cfg.lastVerifiedAt.toISOString() : null,
    lastError: cfg.lastError,
    oauthClientConfigured,
    oauthClientId,
    hasOAuthClientSecret,
    vapidPublicKey,
    hasVapidPrivateKey,
    vapidSubject,
    pushConfigured,
    requiredPermissions: REQUIRED_GITHUB_APP_PERMISSIONS,
  };
}

export async function getPlatformGitHubConfigPublic() {
  const cfg = await prisma.platformVcsConfig.findUnique({
    where: { provider: "GITHUB" },
  });
  return sanitizeConfig(cfg);
}

export async function getPlatformGitHubConfigForAdmin(userId: string) {
  if (!(await isPlatformAdmin(userId))) {
    return {
      error: "Only Platform Admins can manage GitHub App configuration.",
      status: 403 as const,
    };
  }
  const cfg = await prisma.platformVcsConfig.findUnique({
    where: { provider: "GITHUB" },
  });
  return { config: sanitizeConfig(cfg) };
}

export async function savePlatformGitHubConfig(
  userId: string,
  input: {
    appId?: string;
    installationId?: string;
    organization?: string;
    privateKeyPem?: string;
    webhookSecret?: string;
    defaultVisibility?: "private" | "public";
    allowVisibilityChoice?: boolean;
    defaultBaseBranch?: string;
    oauthClientId?: string;
    oauthClientSecret?: string;
    vapidPublicKey?: string;
    vapidPrivateKey?: string;
    vapidSubject?: string;
  }
) {
  if (!(await isPlatformAdmin(userId))) {
    return {
      error: "Only Platform Admins can configure GitHub integration.",
      status: 403 as const,
    };
  }

  const existing = await prisma.platformVcsConfig.findUnique({
    where: { provider: "GITHUB" },
  });

  const touchingAppFields = Boolean(
    input.appId !== undefined ||
      input.installationId !== undefined ||
      input.organization !== undefined ||
      input.privateKeyPem?.trim() ||
      input.webhookSecret?.trim()
  );

  const nextAppId = input.appId !== undefined ? input.appId.trim() : existing?.appId ?? null;
  const nextInstallationId =
    input.installationId !== undefined
      ? input.installationId.trim()
      : existing?.installationId ?? null;
  const nextOrganization =
    input.organization !== undefined
      ? input.organization.trim()
      : existing?.organization ?? null;

  if (touchingAppFields && (nextAppId || nextInstallationId || nextOrganization || input.privateKeyPem?.trim())) {
    if (!nextAppId || !nextInstallationId || !nextOrganization) {
      return {
        error: "App ID, Installation ID, and GitHub Organization are required together when configuring the GitHub App.",
        status: 400 as const,
      };
    }
    if (!existing?.privateKeyEncrypted && !input.privateKeyPem?.trim()) {
      return {
        error: "GitHub App Private Key (PEM) is required for initial GitHub App setup.",
        status: 400 as const,
      };
    }
  }

  const privateKeyEncrypted = input.privateKeyPem?.trim()
    ? encryptSecret(input.privateKeyPem.trim())
    : existing?.privateKeyEncrypted ?? null;

  const webhookSecretEncrypted = input.webhookSecret?.trim()
    ? encryptSecret(input.webhookSecret.trim())
    : existing?.webhookSecretEncrypted ?? null;

  const oauthClientId =
    input.oauthClientId !== undefined
      ? input.oauthClientId.trim() || null
      : existing?.oauthClientId ?? null;

  const oauthClientSecretEncrypted = input.oauthClientSecret?.trim()
    ? encryptSecret(input.oauthClientSecret.trim())
    : existing?.oauthClientSecretEncrypted ?? null;

  const vapidPublicKey =
    input.vapidPublicKey !== undefined
      ? input.vapidPublicKey.trim() || null
      : existing?.vapidPublicKey ?? null;

  const vapidPrivateKeyEncrypted = input.vapidPrivateKey?.trim()
    ? encryptSecret(input.vapidPrivateKey.trim())
    : existing?.vapidPrivateKeyEncrypted ?? null;

  const vapidSubject =
    input.vapidSubject !== undefined
      ? input.vapidSubject.trim() || null
      : existing?.vapidSubject ?? null;

  const saved = await prisma.platformVcsConfig.upsert({
    where: { provider: "GITHUB" },
    create: {
      provider: "GITHUB",
      appId: nextAppId,
      installationId: nextInstallationId,
      organization: nextOrganization,
      privateKeyEncrypted,
      webhookSecretEncrypted,
      oauthClientId,
      oauthClientSecretEncrypted,
      vapidPublicKey,
      vapidPrivateKeyEncrypted,
      vapidSubject,
      defaultVisibility: input.defaultVisibility === "public" ? "public" : "private",
      allowVisibilityChoice: Boolean(input.allowVisibilityChoice),
      defaultBaseBranch: input.defaultBaseBranch?.trim() || "main",
      status: "DISCONNECTED",
      configuredById: userId,
    },
    update: {
      appId: nextAppId,
      installationId: nextInstallationId,
      organization: nextOrganization,
      privateKeyEncrypted,
      webhookSecretEncrypted,
      oauthClientId,
      oauthClientSecretEncrypted,
      vapidPublicKey,
      vapidPrivateKeyEncrypted,
      vapidSubject,
      ...(input.defaultVisibility !== undefined && {
        defaultVisibility:
          input.defaultVisibility === "public" ? "public" : "private",
      }),
      ...(input.allowVisibilityChoice !== undefined && {
        allowVisibilityChoice: Boolean(input.allowVisibilityChoice),
      }),
      ...(input.defaultBaseBranch !== undefined && {
        defaultBaseBranch: input.defaultBaseBranch.trim() || "main",
      }),
      configuredById: userId,
    },
  });

  return { config: sanitizeConfig(saved) };
}

export async function generateAndSaveVapidKeys(userId: string, subject?: string) {
  if (!(await isPlatformAdmin(userId))) {
    return {
      error: "Only Platform Admins can generate VAPID keys.",
      status: 403 as const,
    };
  }

  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  const publicKey = ecdh
    .getPublicKey(undefined, "uncompressed")
    .toString("base64url");
  const rawPriv = ecdh.getPrivateKey();
  const paddedPriv = Buffer.alloc(32);
  rawPriv.copy(paddedPriv, 32 - rawPriv.length);
  const privateKey = paddedPriv.toString("base64url");

  const saved = await prisma.platformVcsConfig.upsert({
    where: { provider: "GITHUB" },
    create: {
      provider: "GITHUB",
      vapidPublicKey: publicKey,
      vapidPrivateKeyEncrypted: encryptSecret(privateKey),
      vapidSubject: subject?.trim() || "mailto:admin@localhost",
      configuredById: userId,
    },
    update: {
      vapidPublicKey: publicKey,
      vapidPrivateKeyEncrypted: encryptSecret(privateKey),
      ...(subject?.trim() ? { vapidSubject: subject.trim() } : {}),
      configuredById: userId,
    },
  });

  return { config: sanitizeConfig(saved) };
}

export async function getGitHubOAuthCredentials(): Promise<{
  clientId: string | null;
  clientSecret: string | null;
  configured: boolean;
}> {
  const cfg = await prisma.platformVcsConfig.findUnique({
    where: { provider: "GITHUB" },
    select: { oauthClientId: true, oauthClientSecretEncrypted: true },
  });

  const clientId =
    cfg?.oauthClientId || process.env.GITHUB_OAUTH_CLIENT_ID || null;
  const clientSecret = cfg?.oauthClientSecretEncrypted
    ? decryptSecret(cfg.oauthClientSecretEncrypted)
    : process.env.GITHUB_OAUTH_CLIENT_SECRET || null;

  return {
    clientId,
    clientSecret,
    configured: Boolean(clientId && clientSecret),
  };
}

export async function verifyPlatformGitHubConfig(userId: string) {
  if (!(await isPlatformAdmin(userId))) {
    return {
      error: "Only Platform Admins can verify GitHub integration.",
      status: 403 as const,
    };
  }

  const cfg = await prisma.platformVcsConfig.findUnique({
    where: { provider: "GITHUB" },
  });

  if (
    !cfg ||
    !cfg.appId ||
    !cfg.installationId ||
    !cfg.organization ||
    !cfg.privateKeyEncrypted
  ) {
    return {
      error: "GitHub App credentials are not configured yet.",
      status: 400 as const,
    };
  }

  try {
    const privateKeyPem = decryptSecret(cfg.privateKeyEncrypted);
    const verified = await verifyGitHubAppAndInstallation({
      appId: cfg.appId,
      privateKeyPem,
      installationId: cfg.installationId,
      organization: cfg.organization,
    });

    if (verified.installationAccountType !== "Organization") {
      const msg = `Installation target is a ${verified.installationAccountType}. GitHub App installation tokens can only create repositories in an Organization.`;
      const errored = await prisma.platformVcsConfig.update({
        where: { id: cfg.id },
        data: {
          status: "ERROR",
          lastError: msg,
        },
      });
      return {
        error: msg,
        status: 400 as const,
        config: sanitizeConfig(errored),
      };
    }

    const updated = await prisma.platformVcsConfig.update({
      where: { id: cfg.id },
      data: {
        appSlug: verified.appSlug,
        status: "CONNECTED",
        lastVerifiedAt: new Date(),
        lastError: null,
      },
    });

    return {
      config: sanitizeConfig(updated),
      verification: verified,
    };
  } catch (err) {
    const message =
      err instanceof GitHubApiError
        ? `GitHub API (${err.status}): ${err.message}`
        : err instanceof Error
          ? err.message
          : "Verification failed.";

    const errored = await prisma.platformVcsConfig.update({
      where: { id: cfg.id },
      data: {
        status: "ERROR",
        lastError: message,
      },
    });

    return {
      error: message,
      status: 400 as const,
      config: sanitizeConfig(errored),
    };
  }
}

export async function disconnectPlatformGitHubConfig(userId: string) {
  if (!(await isPlatformAdmin(userId))) {
    return {
      error: "Only Platform Admins can disconnect GitHub integration.",
      status: 403 as const,
    };
  }

  const existing = await prisma.platformVcsConfig.findUnique({
    where: { provider: "GITHUB" },
  });

  if (!existing) {
    return { config: sanitizeConfig(null) };
  }

  const updated = await prisma.platformVcsConfig.update({
    where: { id: existing.id },
    data: {
      privateKeyEncrypted: null,
      webhookSecretEncrypted: null,
      status: "DISCONNECTED",
      lastError: null,
    },
  });

  return { config: sanitizeConfig(updated) };
}

export async function getActivePlatformGitHubContext() {
  const cfg = await prisma.platformVcsConfig.findUnique({
    where: { provider: "GITHUB" },
  });

  if (
    !cfg ||
    cfg.status !== "CONNECTED" ||
    !cfg.appId ||
    !cfg.installationId ||
    !cfg.organization ||
    !cfg.privateKeyEncrypted
  ) {
    return null;
  }

  const privateKeyPem = decryptSecret(cfg.privateKeyEncrypted);
  const token = await getInstallationAccessToken({
    appId: cfg.appId,
    privateKeyPem,
    installationId: cfg.installationId,
  });

  return {
    config: cfg,
    token,
  };
}

export async function getPlatformWebhookSecret(): Promise<{
  configId: string | null;
  secret: string | null;
}> {
  const envSecret = process.env.GITHUB_WEBHOOK_SECRET || null;
  const cfg = await prisma.platformVcsConfig.findUnique({
    where: { provider: "GITHUB" },
    select: { id: true, webhookSecretEncrypted: true },
  });

  if (cfg?.webhookSecretEncrypted) {
    return {
      configId: cfg.id,
      secret: decryptSecret(cfg.webhookSecretEncrypted),
    };
  }

  return {
    configId: cfg?.id ?? null,
    secret: envSecret,
  };
}

// ------------------------------------------------
// USER PERSONAL GITHUB OAUTH CONNECTION
// ------------------------------------------------

export async function getUserGitHubConnection(userId: string) {
  const conn = await prisma.vcsConnection.findFirst({
    where: { ownerUserId: userId, provider: "GITHUB" },
    select: {
      id: true,
      provider: true,
      externalAccountId: true,
      accountLogin: true,
      avatarUrl: true,
      status: true,
      lastVerifiedAt: true,
      lastError: true,
      tokenExpiresAt: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  const oauthCreds = await getGitHubOAuthCredentials();

  return {
    connected: Boolean(conn && conn.status === "CONNECTED"),
    oauthConfigured: oauthCreds.configured,
    connection: conn,
  };
}

export async function linkVerifiedGitHubUserAccount(params: {
  userId: string;
  code: string;
}) {
  const { clientId, clientSecret } = await getGitHubOAuthCredentials();

  if (!clientId || !clientSecret) {
    throw new Error(
      "GitHub OAuth Client ID and Secret must be configured in Admin Settings → GitHub."
    );
  }

  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code: params.code,
    }),
  });

  const tokenPayload = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };

  if (!tokenRes.ok || !tokenPayload.access_token) {
    throw new Error(
      tokenPayload.error_description ||
        tokenPayload.error ||
        "Failed to exchange GitHub OAuth code."
    );
  }

  const userRes = await fetch("https://api.github.com/user", {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${tokenPayload.access_token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });

  if (!userRes.ok) {
    throw new Error("Failed to verify GitHub user profile.");
  }

  const ghUser = (await userRes.json()) as {
    id: number;
    login: string;
    avatar_url?: string;
  };

  const externalAccountId = String(ghUser.id);
  const accessTokenEncrypted = encryptSecret(tokenPayload.access_token);
  const refreshTokenEncrypted = tokenPayload.refresh_token
    ? encryptSecret(tokenPayload.refresh_token)
    : null;
  const tokenExpiresAt = tokenPayload.expires_in
    ? new Date(Date.now() + tokenPayload.expires_in * 1000)
    : null;

  // Ensure single active GitHub link for this platform user
  await prisma.vcsConnection.deleteMany({
    where: {
      ownerUserId: params.userId,
      provider: "GITHUB",
      NOT: { externalAccountId },
    },
  });

  const connection = await prisma.vcsConnection.upsert({
    where: {
      ownerUserId_provider_externalAccountId: {
        ownerUserId: params.userId,
        provider: "GITHUB",
        externalAccountId,
      },
    },
    create: {
      provider: "GITHUB",
      ownerUserId: params.userId,
      externalAccountId,
      accountLogin: ghUser.login,
      avatarUrl: ghUser.avatar_url ?? null,
      status: "CONNECTED",
      lastVerifiedAt: new Date(),
      accessTokenEncrypted,
      refreshTokenEncrypted,
      tokenExpiresAt,
    },
    update: {
      accountLogin: ghUser.login,
      avatarUrl: ghUser.avatar_url ?? null,
      status: "CONNECTED",
      lastVerifiedAt: new Date(),
      lastError: null,
      accessTokenEncrypted,
      refreshTokenEncrypted,
      tokenExpiresAt,
    },
    select: {
      id: true,
      externalAccountId: true,
      accountLogin: true,
      avatarUrl: true,
      status: true,
      lastVerifiedAt: true,
    },
  });

  return connection;
}

export async function disconnectUserGitHubAccount(userId: string) {
  await prisma.vcsConnection.updateMany({
    where: { ownerUserId: userId, provider: "GITHUB" },
    data: {
      status: "DISCONNECTED",
      accessTokenEncrypted: null,
      refreshTokenEncrypted: null,
      tokenExpiresAt: null,
    },
  });
  return { disconnected: true };
}

export async function linkPersonalGitHubToken(params: {
  userId: string;
  token: string;
}) {
  const cleanToken = params.token.trim();
  if (!cleanToken) {
    return {
      error: "GitHub access token is required.",
      status: 400 as const,
    };
  }

  let verified: Awaited<ReturnType<typeof verifyPersonalGitHubToken>>;
  try {
    verified = await verifyPersonalGitHubToken(cleanToken);
  } catch (err) {
    const msg =
      err instanceof GitHubApiError
        ? `GitHub rejected token (${err.status}): ${err.message}`
        : "Failed to verify token with GitHub.";
    return { error: msg, status: 400 as const };
  }

  // Note: Fine-grained PATs omit x-oauth-scopes header (empty array), while classic PATs include scopes.
  // For classic PATs, require 'repo' or 'public_repo' so project/branch creation actually succeeds.
  if (
    verified.scopes.length > 0 &&
    !verified.scopes.includes("repo") &&
    !verified.scopes.includes("public_repo")
  ) {
    return {
      error:
        "This classic GitHub token is missing the 'repo' scope required to create project repositories and ticket branches.",
      status: 400 as const,
    };
  }

  const accessTokenEncrypted = encryptSecret(cleanToken);

  await prisma.vcsConnection.deleteMany({
    where: {
      ownerUserId: params.userId,
      provider: "GITHUB",
      NOT: { externalAccountId: verified.id },
    },
  });

  const connection = await prisma.vcsConnection.upsert({
    where: {
      ownerUserId_provider_externalAccountId: {
        ownerUserId: params.userId,
        provider: "GITHUB",
        externalAccountId: verified.id,
      },
    },
    create: {
      provider: "GITHUB",
      ownerUserId: params.userId,
      externalAccountId: verified.id,
      accountLogin: verified.login,
      avatarUrl: verified.avatarUrl,
      status: "CONNECTED",
      lastVerifiedAt: new Date(),
      accessTokenEncrypted,
    },
    update: {
      accountLogin: verified.login,
      avatarUrl: verified.avatarUrl,
      status: "CONNECTED",
      lastVerifiedAt: new Date(),
      lastError: null,
      accessTokenEncrypted,
    },
    select: {
      id: true,
      externalAccountId: true,
      accountLogin: true,
      avatarUrl: true,
      status: true,
      lastVerifiedAt: true,
    },
  });

  return { connection };
}

export async function getUserActiveGitHubToken(userId: string): Promise<{
  connectionId: string;
  accountLogin: string;
  externalAccountId: string;
  token: string;
} | null> {
  const conn = await prisma.vcsConnection.findFirst({
    where: {
      ownerUserId: userId,
      provider: "GITHUB",
      status: "CONNECTED",
    },
    select: {
      id: true,
      accountLogin: true,
      externalAccountId: true,
      accessTokenEncrypted: true,
    },
  });

  if (!conn?.accessTokenEncrypted) return null;

  try {
    return {
      connectionId: conn.id,
      accountLogin: conn.accountLogin,
      externalAccountId: conn.externalAccountId,
      token: decryptSecret(conn.accessTokenEncrypted),
    };
  } catch {
    return null;
  }
}
