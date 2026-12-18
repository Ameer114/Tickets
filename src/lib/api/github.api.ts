import { apiFetch } from "@/lib/api-client";
import type { ProvisioningStatus, PullRequestState, ReviewState, VcsConnectionStatus } from "./types";

export type RequiredGitHubPermission = {
  scope: string;
  access: string;
  reason: string;
};

export type PlatformGitHubConfig = {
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
  status: VcsConnectionStatus;
  lastVerifiedAt: string | null;
  lastError: string | null;
  oauthClientConfigured: boolean;
  oauthClientId: string | null;
  hasOAuthClientSecret: boolean;
  vapidPublicKey: string | null;
  hasVapidPrivateKey: boolean;
  vapidSubject: string;
  pushConfigured: boolean;
  requiredPermissions: RequiredGitHubPermission[];
};

export type PublicGitHubStatus = {
  status: VcsConnectionStatus;
  configured: boolean;
  organization: string | null;
  defaultVisibility: "private" | "public";
  allowVisibilityChoice: boolean;
  defaultBaseBranch: string;
  lastVerifiedAt: string | null;
  oauthClientConfigured: boolean;
};

export type UserGitHubConnection = {
  id: string;
  provider: string;
  externalAccountId: string;
  accountLogin: string;
  avatarUrl: string | null;
  status: VcsConnectionStatus;
  lastVerifiedAt: string | null;
  lastError: string | null;
  tokenExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type VcsBranchInfo = {
  id: string;
  repositoryId: string;
  name: string;
  url: string | null;
  baseBranch: string | null;
  isDefault: boolean;
  isProtected: boolean;
  lastCommitSha: string | null;
  provisioningStatus: ProvisioningStatus;
  lastSyncedAt: string | null;
  lastError: string | null;
  createdAt: string;
};

export type VcsPullRequestInfo = {
  id: string;
  externalPrId: string;
  number: number;
  title: string;
  description: string | null;
  url: string;
  sourceBranch: string;
  targetBranch: string;
  state: PullRequestState;
  reviewState: ReviewState;
  authorLogin: string | null;
  mergedAt: string | null;
  lastSyncedAt: string;
  reviews?: Array<{
    id: string;
    externalReviewerLogin: string | null;
    state: ReviewState;
    body: string | null;
    submittedAt: string | null;
  }>;
};

export type VcsCommitInfo = {
  id: string;
  sha: string;
  message: string;
  authorLogin: string | null;
  authorEmail: string | null;
  url: string;
  committedAt: string | null;
};

export type VcsRepositoryInfo = {
  id: string;
  projectId: string;
  externalRepoId: string | null;
  owner: string | null;
  name: string;
  fullName: string;
  htmlUrl: string | null;
  defaultBranch: string | null;
  visibility: string;
  isPrivate: boolean;
  isArchived: boolean;
  provisioningStatus: ProvisioningStatus;
  branchNamingPattern: string;
  lastSyncedAt: string | null;
  lastError: string | null;
  branches?: VcsBranchInfo[];
  pullRequests?: VcsPullRequestInfo[];
};

export type VcsSyncJobInfo = {
  id: string;
  type: string;
  status: string;
  attempts: number;
  lastError: string | null;
  nextRetryAt: string | null;
  updatedAt: string;
};

export type ProjectGitHubIntegrationResponse = {
  githubSyncEnabled: boolean;
  repository: VcsRepositoryInfo | null;
  syncJobs: VcsSyncJobInfo[];
  platformStatus: VcsConnectionStatus;
  platformDefaults: {
    status: VcsConnectionStatus;
    organization: string | null;
    defaultVisibility: string;
    allowVisibilityChoice: boolean;
    defaultBaseBranch: string;
  } | null;
};

export type TicketGitHubIntegrationResponse = {
  githubSyncEnabled: boolean;
  githubBranchEnabled: boolean;
  ticketId: string;
  ticketKey: string;
  branches: Array<{
    id: string;
    ticketId: string;
    branchId: string;
    assignedDeveloperId: string | null;
    permissionStatus: ProvisioningStatus;
    githubRulesetId: string | null;
    permissionError: string | null;
    permissionGrantedAt: string | null;
    permissionRevokedAt: string | null;
    lastSyncedAt: string | null;
    branch: VcsBranchInfo & {
      repository: {
        id: string;
        name: string;
        fullName: string;
        htmlUrl: string | null;
        defaultBranch: string | null;
        provisioningStatus: ProvisioningStatus;
      };
    };
  }>;
  pullRequests: VcsPullRequestInfo[];
  commits: VcsCommitInfo[];
  assigneeGitHub: {
    accountLogin: string;
    avatarUrl: string | null;
    status: VcsConnectionStatus;
  } | null;
};

export const githubApi = {
  getPublicStatus: () =>
    apiFetch<PublicGitHubStatus>("/api/integrations/github/status"),

  getMyConnection: () =>
    apiFetch<{
      connected: boolean;
      oauthConfigured: boolean;
      connection: UserGitHubConnection | null;
    }>("/api/integrations/github/me"),

  connectPersonalToken: (token: string) =>
    apiFetch<{
      message: string;
      connection: UserGitHubConnection;
    }>("/api/integrations/github/me", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),

  disconnectMe: () =>
    apiFetch<{ message: string; disconnected: boolean }>(
      "/api/integrations/github/me",
      { method: "DELETE" }
    ),

  adminGetConfig: () =>
    apiFetch<{ config: PlatformGitHubConfig }>("/api/admin/integrations/github"),

  adminSaveConfig: (data: {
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
  }) =>
    apiFetch<{ message: string; config: PlatformGitHubConfig }>(
      "/api/admin/integrations/github",
      {
        method: "PUT",
        body: JSON.stringify(data),
      }
    ),

  adminGenerateVapidKeys: (subject?: string) =>
    apiFetch<{ message: string; config: PlatformGitHubConfig }>(
      "/api/admin/integrations/push/generate",
      {
        method: "POST",
        body: JSON.stringify(subject ? { subject } : {}),
      }
    ),

  adminVerify: () =>
    apiFetch<{
      message: string;
      config: PlatformGitHubConfig;
      verification?: {
        appSlug: string;
        installationAccountLogin: string;
        installationAccountType: string;
      };
    }>("/api/admin/integrations/github/verify", {
      method: "POST",
    }),

  adminDisconnect: () =>
    apiFetch<{ message: string; config: PlatformGitHubConfig }>(
      "/api/admin/integrations/github",
      { method: "DELETE" }
    ),

  getProjectIntegration: (projectId: string) =>
    apiFetch<ProjectGitHubIntegrationResponse>(
      `/api/projects/${projectId}/github`
    ),

  retryProjectRepo: (
    projectId: string,
    visibility?: "private" | "public"
  ) =>
    apiFetch<ProjectGitHubIntegrationResponse & { message: string }>(
      `/api/projects/${projectId}/github`,
      {
        method: "POST",
        body: JSON.stringify(visibility ? { visibility } : {}),
      }
    ),

  updateProjectIntegration: (
    projectId: string,
    data: {
      githubSyncEnabled?: boolean;
      defaultBranch?: string;
      branchNamingPattern?: string;
    }
  ) =>
    apiFetch<{
      message: string;
      repository: VcsRepositoryInfo | null;
      githubSyncEnabled?: boolean;
    }>(
      `/api/projects/${projectId}/github`,
      {
        method: "PATCH",
        body: JSON.stringify(data),
      }
    ),

  getTicketIntegration: (projectId: string, ticketId: string) =>
    apiFetch<TicketGitHubIntegrationResponse>(
      `/api/projects/${projectId}/tickets/${ticketId}/github`
    ),

  retryTicketGitHub: (
    projectId: string,
    ticketId: string,
    enableBranch?: boolean
  ) =>
    apiFetch<TicketGitHubIntegrationResponse & { message: string }>(
      `/api/projects/${projectId}/tickets/${ticketId}/github`,
      {
        method: "POST",
        body: JSON.stringify(enableBranch ? { enableBranch: true } : {}),
      }
    ),
};
