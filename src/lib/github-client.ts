import crypto from "node:crypto";

export class GitHubApiError extends Error {
  status: number;
  documentationUrl?: string;
  isPlanLimitation: boolean;
  isRateLimit: boolean;

  constructor(
    message: string,
    status: number,
    options?: {
      documentationUrl?: string;
      isPlanLimitation?: boolean;
      isRateLimit?: boolean;
    }
  ) {
    super(message);
    this.name = "GitHubApiError";
    this.status = status;
    this.documentationUrl = options?.documentationUrl;
    this.isPlanLimitation = Boolean(options?.isPlanLimitation);
    this.isRateLimit = Boolean(options?.isRateLimit);
  }
}

const GITHUB_API_BASE = "https://api.github.com";
const GITHUB_API_VERSION = "2022-11-28";

type CachedToken = {
  token: string;
  expiresAtMs: number;
};

const tokenCache = new Map<string, CachedToken>();

function normalizePrivateKey(pem: string): string {
  return pem.replace(/\\n/g, "\n").trim();
}

export function createGitHubAppJwt(appId: string, privateKeyPem: string): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(
    JSON.stringify({ alg: "RS256", typ: "JWT" })
  ).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      iat: nowSec - 60,
      exp: nowSec + 9 * 60,
      iss: appId,
    })
  ).toString("base64url");

  const signingInput = `${header}.${payload}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const signature = signer
    .sign(normalizePrivateKey(privateKeyPem))
    .toString("base64url");

  return `${signingInput}.${signature}`;
}

function isPlanRestrictionMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("upgrade to github pro") ||
    lower.includes("make this repository public") ||
    lower.includes("enterprise") ||
    lower.includes("ruleset") && lower.includes("plan") ||
    lower.includes("protected branch") && lower.includes("plan")
  );
}

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function githubFetch<T>(
  path: string,
  options: {
    method?: string;
    token: string;
    body?: unknown;
    retries?: number;
  }
): Promise<T> {
  const maxRetries = options.retries ?? 2;
  const url = path.startsWith("http") ? path : `${GITHUB_API_BASE}${path}`;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const res = await fetch(url, {
      method: options.method ?? "GET",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${options.token}`,
        "X-GitHub-Api-Version": GITHUB_API_VERSION,
        ...(options.body !== undefined
          ? { "Content-Type": "application/json" }
          : {}),
      },
      body:
        options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    if (res.status === 204) {
      return undefined as T;
    }

    const payload = await res.json().catch(() => null);

    if (res.ok) {
      return payload as T;
    }

    const message =
      (payload && typeof payload.message === "string" && payload.message) ||
      `GitHub API error (${res.status})`;
    const remaining = res.headers.get("x-ratelimit-remaining");
    const isRateLimit = res.status === 429 || (res.status === 403 && remaining === "0");
    const isTransient = res.status >= 500 || isRateLimit;

    if (isTransient && attempt < maxRetries) {
      const backoffMs = 400 * Math.pow(2, attempt);
      await sleep(backoffMs);
      continue;
    }

    throw new GitHubApiError(message, res.status, {
      documentationUrl:
        payload && typeof payload.documentation_url === "string"
          ? payload.documentation_url
          : undefined,
      isPlanLimitation: isPlanRestrictionMessage(message),
      isRateLimit,
    });
  }

  throw new GitHubApiError("GitHub API retries exhausted.", 503);
}

export async function getInstallationAccessToken(params: {
  appId: string;
  privateKeyPem: string;
  installationId: string;
}): Promise<string> {
  const cacheKey = `${params.appId}:${params.installationId}`;
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAtMs - Date.now() > 60_000) {
    return cached.token;
  }

  const appJwt = createGitHubAppJwt(params.appId, params.privateKeyPem);
  const res = await githubFetch<{ token: string; expires_at: string }>(
    `/app/installations/${encodeURIComponent(params.installationId)}/access_tokens`,
    {
      method: "POST",
      token: appJwt,
    }
  );

  tokenCache.set(cacheKey, {
    token: res.token,
    expiresAtMs: Date.parse(res.expires_at),
  });

  return res.token;
}

export async function verifyGitHubAppAndInstallation(params: {
  appId: string;
  privateKeyPem: string;
  installationId: string;
  organization: string;
}) {
  const appJwt = createGitHubAppJwt(params.appId, params.privateKeyPem);

  const [appInfo, installationInfo] = await Promise.all([
    githubFetch<{
      id: number;
      slug: string;
      name: string;
      permissions: Record<string, string>;
    }>("/app", { token: appJwt }),
    githubFetch<{
      id: number;
      account: { login: string; type: string; id: number };
      permissions: Record<string, string>;
    }>(`/app/installations/${encodeURIComponent(params.installationId)}`, {
      token: appJwt,
    }),
  ]);

  const token = await getInstallationAccessToken(params);
  const orgInfo = await githubFetch<{
    id: number;
    login: string;
    plan?: { name?: string };
  }>(`/orgs/${encodeURIComponent(params.organization)}`, {
    token,
  });

  return {
    appId: String(appInfo.id),
    appSlug: appInfo.slug,
    appName: appInfo.name,
    installationAccount: installationInfo.account.login,
    installationAccountType: installationInfo.account.type,
    permissions: installationInfo.permissions,
    orgLogin: orgInfo.login,
    orgPlan: orgInfo.plan?.name ?? null,
  };
}

export function sanitizeRepoName(projectName: string, projectKey?: string): string {
  const base = projectName
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/\.git$/i, "");
  const fallback = (projectKey || "project").replace(/[^A-Za-z0-9._-]+/g, "-");
  return (base || fallback).slice(0, 95);
}

export function sanitizeBranchName(ticketKey: string, title: string): string {
  const slug = title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);
  const cleanKey = ticketKey.trim().replace(/[^A-Za-z0-9_-]+/g, "-");
  return slug ? `${cleanKey}-${slug}` : cleanKey;
}

export type GitHubRepoResult = {
  id: number;
  name: string;
  full_name: string;
  html_url: string;
  default_branch: string;
  private: boolean;
  owner: { login: string };
};

export async function createOrGetOrganizationRepo(params: {
  organization: string;
  name: string;
  description: string | null;
  isPrivate: boolean;
  token: string;
}): Promise<GitHubRepoResult> {
  const repoName = sanitizeRepoName(params.name);

  // Idempotency check first: see if the repo already exists under this org
  try {
    return await githubFetch<GitHubRepoResult>(
      `/repos/${encodeURIComponent(params.organization)}/${encodeURIComponent(repoName)}`,
      { token: params.token }
    );
  } catch (err) {
    if (!(err instanceof GitHubApiError) || err.status !== 404) {
      throw err;
    }
  }

  return githubFetch<GitHubRepoResult>(
    `/orgs/${encodeURIComponent(params.organization)}/repos`,
    {
      method: "POST",
      token: params.token,
      body: {
        name: repoName,
        description: params.description ?? undefined,
        private: params.isPrivate,
        auto_init: true,
      },
    }
  );
}

export async function getBranchHeadSha(params: {
  owner: string;
  repo: string;
  branch: string;
  token: string;
}): Promise<string> {
  const ref = await githubFetch<{ object: { sha: string } }>(
    `/repos/${encodeURIComponent(params.owner)}/${encodeURIComponent(params.repo)}/git/ref/heads/${encodeURIComponent(params.branch)}`,
    { token: params.token }
  );
  return ref.object.sha;
}

export async function createOrGetBranch(params: {
  owner: string;
  repo: string;
  branchName: string;
  baseBranch: string;
  token: string;
}): Promise<{ sha: string; ref: string; alreadyExisted: boolean }> {
  try {
    const existingSha = await getBranchHeadSha({
      owner: params.owner,
      repo: params.repo,
      branch: params.branchName,
      token: params.token,
    });
    return {
      sha: existingSha,
      ref: `refs/heads/${params.branchName}`,
      alreadyExisted: true,
    };
  } catch (err) {
    if (!(err instanceof GitHubApiError) || err.status !== 404) {
      throw err;
    }
  }

  const baseSha = await getBranchHeadSha({
    owner: params.owner,
    repo: params.repo,
    branch: params.baseBranch,
    token: params.token,
  });

  const created = await githubFetch<{ ref: string; object: { sha: string } }>(
    `/repos/${encodeURIComponent(params.owner)}/${encodeURIComponent(params.repo)}/git/refs`,
    {
      method: "POST",
      token: params.token,
      body: {
        ref: `refs/heads/${params.branchName}`,
        sha: baseSha,
      },
    }
  );

  return {
    sha: created.object.sha,
    ref: created.ref,
    alreadyExisted: false,
  };
}

export async function addRepoCollaborator(params: {
  owner: string;
  repo: string;
  username: string;
  permission?: "pull" | "push";
  token: string;
}): Promise<void> {
  await githubFetch(
    `/repos/${encodeURIComponent(params.owner)}/${encodeURIComponent(params.repo)}/collaborators/${encodeURIComponent(params.username)}`,
    {
      method: "PUT",
      token: params.token,
      body: {
        permission: params.permission ?? "push",
      },
    }
  );
}

export async function upsertSingleWriterBranchRuleset(params: {
  owner: string;
  repo: string;
  branchName: string;
  ticketKey: string;
  assignedGitHubUserId: string | null;
  appId: string;
  existingRulesetId?: string | null;
  token: string;
}): Promise<{ rulesetId: string }> {
  const bypassActors: Array<{
    actor_id: number;
    actor_type: "User" | "Integration";
    bypass_mode: "always";
  }> = [
    {
      actor_id: Number(params.appId),
      actor_type: "Integration",
      bypass_mode: "always",
    },
  ];

  if (params.assignedGitHubUserId) {
    bypassActors.push({
      actor_id: Number(params.assignedGitHubUserId),
      actor_type: "User",
      bypass_mode: "always",
    });
  }

  const body = {
    name: `trackflow-${params.ticketKey}`,
    target: "branch",
    enforcement: "active",
    conditions: {
      ref_name: {
        include: [`refs/heads/${params.branchName}`],
        exclude: [],
      },
    },
    bypass_actors: bypassActors,
    rules: [
      {
        type: "update",
        parameters: {
          update_allows_fetch_and_merge: false,
        },
      },
      { type: "deletion" },
      { type: "non_fast_forward" },
    ],
  };

  if (params.existingRulesetId) {
    try {
      const updated = await githubFetch<{ id: number }>(
        `/repos/${encodeURIComponent(params.owner)}/${encodeURIComponent(params.repo)}/rulesets/${encodeURIComponent(params.existingRulesetId)}`,
        {
          method: "PUT",
          token: params.token,
          body,
        }
      );
      return { rulesetId: String(updated.id) };
    } catch (err) {
      if (!(err instanceof GitHubApiError) || err.status !== 404) {
        throw err;
      }
    }
  }

  const created = await githubFetch<{ id: number }>(
    `/repos/${encodeURIComponent(params.owner)}/${encodeURIComponent(params.repo)}/rulesets`,
    {
      method: "POST",
      token: params.token,
      body,
    }
  );
  return { rulesetId: String(created.id) };
}

export async function verifyPersonalGitHubToken(token: string): Promise<{
  id: string;
  login: string;
  avatarUrl: string | null;
  scopes: string[];
}> {
  const res = await fetch(`${GITHUB_API_BASE}/user`, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token.trim()}`,
      "X-GitHub-Api-Version": GITHUB_API_VERSION,
      "User-Agent": "TrackFlow-Jira-Integration",
    },
    cache: "no-store",
  });

  if (!res.ok) {
    const bodyText = await res.text().catch(() => "");
    let message = `GitHub token verification failed (${res.status})`;
    try {
      const parsed = JSON.parse(bodyText) as { message?: string };
      if (parsed.message) message = parsed.message;
    } catch {
      // ignore non-json
    }
    throw new GitHubApiError(message, res.status);
  }

  const ghUser = (await res.json()) as {
    id: number;
    login: string;
    avatar_url?: string;
  };

  const scopeHeader = res.headers.get("x-oauth-scopes") || "";
  const scopes = scopeHeader
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    id: String(ghUser.id),
    login: ghUser.login,
    avatarUrl: ghUser.avatar_url ?? null,
    scopes,
  };
}

export async function createOrGetPersonalRepo(params: {
  ownerLogin: string;
  name: string;
  description: string | null;
  isPrivate: boolean;
  token: string;
}): Promise<GitHubRepoResult> {
  const repoName = sanitizeRepoName(params.name);

  try {
    return await githubFetch<GitHubRepoResult>(
      `/repos/${encodeURIComponent(params.ownerLogin)}/${encodeURIComponent(repoName)}`,
      { token: params.token }
    );
  } catch (err) {
    if (!(err instanceof GitHubApiError) || err.status !== 404) {
      throw err;
    }
  }

  return githubFetch<GitHubRepoResult>(`/user/repos`, {
    method: "POST",
    token: params.token,
    body: {
      name: repoName,
      description: params.description ?? undefined,
      private: params.isPrivate,
      auto_init: true,
    },
  });
}

export async function acceptRepositoryInvitations(params: {
  owner: string;
  repo: string;
  developerToken: string;
}): Promise<boolean> {
  try {
    const invitations = await githubFetch<
      Array<{
        id: number;
        repository?: { full_name?: string; owner?: { login?: string }; name?: string };
      }>
    >(`/user/repository_invitations`, {
      token: params.developerToken,
    });

    const targetFullName = `${params.owner}/${params.repo}`.toLowerCase();
    const match = invitations.find(
      (inv) => inv.repository?.full_name?.toLowerCase() === targetFullName
    );
    if (!match) return false;

    await githubFetch(`/user/repository_invitations/${match.id}`, {
      method: "PATCH",
      token: params.developerToken,
    });
    return true;
  } catch {
    return false;
  }
}

export async function removeRepoCollaborator(params: {
  owner: string;
  repo: string;
  username: string;
  token: string;
}): Promise<void> {
  try {
    await githubFetch(
      `/repos/${encodeURIComponent(params.owner)}/${encodeURIComponent(params.repo)}/collaborators/${encodeURIComponent(params.username)}`,
      {
        method: "DELETE",
        token: params.token,
      }
    );
  } catch (err) {
    if (err instanceof GitHubApiError && err.status === 404) {
      return;
    }
    throw err;
  }
}

export async function upsertBranchUserProtection(params: {
  owner: string;
  repo: string;
  branchName: string;
  allowedUsers: string[];
  token: string;
}): Promise<void> {
  await githubFetch(
    `/repos/${encodeURIComponent(params.owner)}/${encodeURIComponent(params.repo)}/branches/${encodeURIComponent(params.branchName)}/protection`,
    {
      method: "PUT",
      token: params.token,
      body: {
        required_status_checks: null,
        enforce_admins: false,
        required_pull_request_reviews: null,
        restrictions: {
          users: params.allowedUsers,
          teams: [],
          apps: [],
        },
        allow_force_pushes: false,
        allow_deletions: false,
      },
    }
  );
}

export async function deleteBranchUserProtection(params: {
  owner: string;
  repo: string;
  branchName: string;
  token: string;
}): Promise<void> {
  try {
    await githubFetch(
      `/repos/${encodeURIComponent(params.owner)}/${encodeURIComponent(params.repo)}/branches/${encodeURIComponent(params.branchName)}/protection`,
      {
        method: "DELETE",
        token: params.token,
      }
    );
  } catch (err) {
    if (err instanceof GitHubApiError && err.status === 404) {
      return;
    }
    throw err;
  }
}

export async function deleteBranchRuleset(params: {
  owner: string;
  repo: string;
  rulesetId: string;
  token: string;
}): Promise<void> {
  try {
    await githubFetch(
      `/repos/${encodeURIComponent(params.owner)}/${encodeURIComponent(params.repo)}/rulesets/${encodeURIComponent(params.rulesetId)}`,
      {
        method: "DELETE",
        token: params.token,
      }
    );
  } catch (err) {
    if (err instanceof GitHubApiError && err.status === 404) {
      return;
    }
    throw err;
  }
}
