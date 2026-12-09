import { prisma } from "@/lib/prisma";
import { decryptSecret } from "@/lib/crypto";
import {
  acceptRepositoryInvitations,
  addRepoCollaborator,
  createOrGetBranch,
  createOrGetOrganizationRepo,
  createOrGetPersonalRepo,
  deleteBranchRuleset,
  deleteBranchUserProtection,
  GitHubApiError,
  removeRepoCollaborator,
  sanitizeBranchName,
  sanitizeRepoName,
  upsertBranchUserProtection,
} from "@/lib/github-client";
import {
  getActivePlatformGitHubContext,
  getUserActiveGitHubToken,
} from "@/services/github-config.service";
import { createNotification } from "@/services/notification.service";

type ResolvedRepoAuth =
  | {
      mode: "PERSONAL";
      connectionId: string;
      ownerUserId: string;
      ownerLogin: string;
      token: string;
      allowVisibilityChoice: true;
      defaultVisibility: "private" | "public";
      defaultBaseBranch: string;
    }
  | {
      mode: "PLATFORM_APP";
      platformConfigId: string;
      organization: string;
      appId: string;
      token: string;
      allowVisibilityChoice: boolean;
      defaultVisibility: "private" | "public";
      defaultBaseBranch: string;
    };

async function resolveProjectGitHubAuth(params: {
  projectId: string;
  projectCreatedById?: string;
  actorUserId?: string;
  existingConnectionId?: string | null;
}): Promise<ResolvedRepoAuth | null> {
  // 1. Existing repository connection (explicit project owner connection)
  if (params.existingConnectionId) {
    const conn = await prisma.vcsConnection.findUnique({
      where: { id: params.existingConnectionId },
    });
    if (conn && conn.status === "CONNECTED" && conn.accessTokenEncrypted) {
      try {
        return {
          mode: "PERSONAL",
          connectionId: conn.id,
          ownerUserId: conn.ownerUserId,
          ownerLogin: conn.accountLogin,
          token: decryptSecret(conn.accessTokenEncrypted),
          allowVisibilityChoice: true,
          defaultVisibility: "private",
          defaultBaseBranch: "main",
        };
      } catch {
        // fall through cleanly
      }
    }
  }

  // 2. Project creator (owner) personal GitHub connection FIRST
  let creatorId = params.projectCreatedById;
  if (!creatorId) {
    const proj = await prisma.project.findUnique({
      where: { id: params.projectId },
      select: { createdById: true },
    });
    creatorId = proj?.createdById;
  }

  if (creatorId) {
    const creatorToken = await getUserActiveGitHubToken(creatorId);
    if (creatorToken) {
      return {
        mode: "PERSONAL",
        connectionId: creatorToken.connectionId,
        ownerUserId: creatorId,
        ownerLogin: creatorToken.accountLogin,
        token: creatorToken.token,
        allowVisibilityChoice: true,
        defaultVisibility: "private",
        defaultBaseBranch: "main",
      };
    }
  }

  // 3. Fallback to acting user (e.g. a Team Lead retrying provisioning)
  if (params.actorUserId && params.actorUserId !== creatorId) {
    const actorToken = await getUserActiveGitHubToken(params.actorUserId);
    if (actorToken) {
      return {
        mode: "PERSONAL",
        connectionId: actorToken.connectionId,
        ownerUserId: params.actorUserId,
        ownerLogin: actorToken.accountLogin,
        token: actorToken.token,
        allowVisibilityChoice: true,
        defaultVisibility: "private",
        defaultBaseBranch: "main",
      };
    }
  }

  // 4. Optional fallback: Platform-level GitHub App (only if configured)
  const ghCtx = await getActivePlatformGitHubContext();
  if (ghCtx && ghCtx.config.organization && ghCtx.config.appId) {
    return {
      mode: "PLATFORM_APP",
      platformConfigId: ghCtx.config.id,
      organization: ghCtx.config.organization,
      appId: ghCtx.config.appId,
      token: ghCtx.token,
      allowVisibilityChoice: ghCtx.config.allowVisibilityChoice,
      defaultVisibility:
        ghCtx.config.defaultVisibility === "public" ? "public" : "private",
      defaultBaseBranch: ghCtx.config.defaultBaseBranch || "main",
    };
  }

  return null;
}

async function recordJob(params: {
  idempotencyKey: string;
  type:
    | "PROVISION_REPO"
    | "PROVISION_BRANCH"
    | "GRANT_BRANCH_ACCESS"
    | "REVOKE_BRANCH_ACCESS";
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";
  projectId?: string;
  ticketId?: string;
  targetUserId?: string;
  lastError?: string | null;
}) {
  const existing = await prisma.vcsSyncJob.findUnique({
    where: { idempotencyKey: params.idempotencyKey },
  });
  const attempts = (existing?.attempts ?? 0) + 1;
  const backoffMinutes = Math.min(60, Math.pow(2, attempts));
  const nextRetryAt =
    params.status === "FAILED" || params.status === "PENDING"
      ? new Date(Date.now() + backoffMinutes * 60_000)
      : null;

  await prisma.vcsSyncJob.upsert({
    where: { idempotencyKey: params.idempotencyKey },
    create: {
      idempotencyKey: params.idempotencyKey,
      type: params.type,
      status: params.status,
      projectId: params.projectId,
      ticketId: params.ticketId,
      targetUserId: params.targetUserId,
      attempts: 1,
      lastError: params.lastError ?? null,
      nextRetryAt,
    },
    update: {
      status: params.status,
      attempts,
      lastError: params.lastError ?? null,
      nextRetryAt,
    },
  });
}

async function getProjectTeamLeadIds(projectId: string): Promise<string[]> {
  const leads = await prisma.projectMember.findMany({
    where: { projectId, role: "TEAM_LEAD" },
    select: { userId: true },
  });
  return leads.map((l) => l.userId);
}

// ------------------------------------------------
// PHASE 3: PROJECT -> GITHUB REPOSITORY PROVISIONING
// ------------------------------------------------

export async function provisionProjectRepository(params: {
  projectId: string;
  actorUserId: string;
  requestedVisibility?: "private" | "public";
  forceEnable?: boolean;
}) {
  let project = await prisma.project.findUnique({
    where: { id: params.projectId },
    include: { vcsRepositories: true },
  });

  if (!project) {
    return { error: "Project not found.", status: 404 as const };
  }

  if (!project.githubSyncEnabled) {
    if (params.forceEnable) {
      project = await prisma.project.update({
        where: { id: project.id },
        data: { githubSyncEnabled: true },
        include: { vcsRepositories: true },
      });
    } else {
      return { skipped: true, disabled: true };
    }
  }

  const existingRepo = project.vcsRepositories[0] ?? null;
  if (
    existingRepo &&
    existingRepo.provisioningStatus === "ACTIVE" &&
    existingRepo.externalRepoId
  ) {
    return { repository: existingRepo, alreadyProvisioned: true };
  }

  const auth = await resolveProjectGitHubAuth({
    projectId: project.id,
    projectCreatedById: project.createdById,
    actorUserId: params.actorUserId,
    existingConnectionId: existingRepo?.connectionId,
  });
  const repoName = existingRepo?.name || sanitizeRepoName(project.name, project.projectKey);

  if (!auth) {
    const msg =
      "Connect your GitHub account in Settings → Integrations so repositories are automatically created in your own GitHub account.";
    const repo = await prisma.vcsRepository.upsert({
      where: { projectId: project.id },
      create: {
        projectId: project.id,
        name: repoName,
        fullName: repoName,
        defaultBranch: "main",
        visibility: params.requestedVisibility ?? "private",
        isPrivate: (params.requestedVisibility ?? "private") !== "public",
        provisioningStatus: "NOT_CONFIGURED",
        lastError: msg,
      },
      update: {
        provisioningStatus: "NOT_CONFIGURED",
        lastError: msg,
      },
    });
    await recordJob({
      idempotencyKey: `repo:${project.id}`,
      type: "PROVISION_REPO",
      status: "PENDING",
      projectId: project.id,
      lastError: repo.lastError,
    });
    return { repository: repo, skipped: true };
  }

  const visibility: "private" | "public" =
    auth.allowVisibilityChoice && params.requestedVisibility
      ? params.requestedVisibility
      : auth.defaultVisibility;

  const targetOwner =
    auth.mode === "PERSONAL" ? auth.ownerLogin : auth.organization;

  try {
    const ghRepo =
      auth.mode === "PERSONAL"
        ? await createOrGetPersonalRepo({
            ownerLogin: auth.ownerLogin,
            name: repoName,
            description: project.description,
            isPrivate: visibility === "private",
            token: auth.token,
          })
        : await createOrGetOrganizationRepo({
            organization: auth.organization,
            name: repoName,
            description: project.description,
            isPrivate: visibility === "private",
            token: auth.token,
          });

    const repo = await prisma.vcsRepository.upsert({
      where: { projectId: project.id },
      create: {
        projectId: project.id,
        connectionId: auth.mode === "PERSONAL" ? auth.connectionId : null,
        platformConfigId:
          auth.mode === "PLATFORM_APP" ? auth.platformConfigId : null,
        externalRepoId: String(ghRepo.id),
        owner: ghRepo.owner.login,
        name: ghRepo.name,
        fullName: ghRepo.full_name,
        htmlUrl: ghRepo.html_url,
        defaultBranch: ghRepo.default_branch || auth.defaultBaseBranch || "main",
        visibility: ghRepo.private ? "private" : "public",
        isPrivate: ghRepo.private,
        provisioningStatus: "ACTIVE",
        lastSyncedAt: new Date(),
        lastError: null,
      },
      update: {
        connectionId: auth.mode === "PERSONAL" ? auth.connectionId : null,
        platformConfigId:
          auth.mode === "PLATFORM_APP" ? auth.platformConfigId : null,
        externalRepoId: String(ghRepo.id),
        owner: ghRepo.owner.login,
        name: ghRepo.name,
        fullName: ghRepo.full_name,
        htmlUrl: ghRepo.html_url,
        defaultBranch: ghRepo.default_branch || auth.defaultBaseBranch || "main",
        visibility: ghRepo.private ? "private" : "public",
        isPrivate: ghRepo.private,
        provisioningStatus: "ACTIVE",
        lastSyncedAt: new Date(),
        lastError: null,
      },
    });

    const defaultBranchName = repo.defaultBranch || "main";
    await prisma.vcsBranch.upsert({
      where: {
        repositoryId_name: {
          repositoryId: repo.id,
          name: defaultBranchName,
        },
      },
      create: {
        repositoryId: repo.id,
        name: defaultBranchName,
        url: `${repo.htmlUrl}/tree/${defaultBranchName}`,
        isDefault: true,
        provisioningStatus: "ACTIVE",
        lastSyncedAt: new Date(),
      },
      update: {
        url: `${repo.htmlUrl}/tree/${defaultBranchName}`,
        isDefault: true,
        provisioningStatus: "ACTIVE",
        lastSyncedAt: new Date(),
      },
    });

    await recordJob({
      idempotencyKey: `repo:${project.id}`,
      type: "PROVISION_REPO",
      status: "COMPLETED",
      projectId: project.id,
    });

    await prisma.activityLog.create({
      data: {
        action: "GITHUB_REPO_PROVISIONED",
        details: { fullName: repo.fullName, htmlUrl: repo.htmlUrl },
        projectId: project.id,
        userId: params.actorUserId,
      },
    });

    await createNotification({
      userId: params.actorUserId,
      type: "REPO_PROVISIONED",
      title: "GitHub repository created",
      message: `Repository ${repo.fullName} is now linked to ${project.name}.`,
      link: `/projects/${project.id}?tab=settings`,
      metadata: { projectId: project.id, fullName: repo.fullName },
    });

    return { repository: repo };
  } catch (err) {
    const errorMessage =
      err instanceof GitHubApiError
        ? `GitHub API (${err.status}): ${err.message}`
        : err instanceof Error
          ? err.message
          : "Repository provisioning failed.";

    const repo = await prisma.vcsRepository.upsert({
      where: { projectId: project.id },
      create: {
        projectId: project.id,
        connectionId: auth.mode === "PERSONAL" ? auth.connectionId : null,
        platformConfigId:
          auth.mode === "PLATFORM_APP" ? auth.platformConfigId : null,
        owner: targetOwner,
        name: repoName,
        fullName: `${targetOwner}/${repoName}`,
        defaultBranch: auth.defaultBaseBranch || "main",
        visibility,
        isPrivate: visibility === "private",
        provisioningStatus: "FAILED",
        lastError: errorMessage,
      },
      update: {
        provisioningStatus: "FAILED",
        lastError: errorMessage,
      },
    });

    await recordJob({
      idempotencyKey: `repo:${project.id}`,
      type: "PROVISION_REPO",
      status: "FAILED",
      projectId: project.id,
      lastError: errorMessage,
    });

    await createNotification({
      userId: params.actorUserId,
      type: "REPO_PROVISIONING_FAILED",
      title: "GitHub repository provisioning failed",
      message: `Could not create GitHub repo for ${project.name}: ${errorMessage}`,
      link: `/projects/${project.id}?tab=settings`,
      metadata: { projectId: project.id },
    });

    return { repository: repo, error: errorMessage };
  }
}

// ------------------------------------------------
// PHASE 4: TICKET -> GITHUB BRANCH PROVISIONING
// ------------------------------------------------

export async function provisionTicketBranch(params: {
  projectId: string;
  ticketId: string;
  actorUserId: string;
  forceEnable?: boolean;
}) {
  const [ticket, repo] = await Promise.all([
    prisma.ticket.findFirst({
      where: { id: params.ticketId, projectId: params.projectId },
      include: {
        project: { select: { githubSyncEnabled: true } },
        branches: { include: { branch: true } },
      },
    }),
    prisma.vcsRepository.findUnique({
      where: { projectId: params.projectId },
    }),
  ]);

  if (!ticket) {
    return { error: "Ticket not found.", status: 404 as const };
  }

  if (!ticket.project.githubSyncEnabled) {
    return { skipped: true, disabled: true };
  }

  if (!ticket.githubBranchEnabled) {
    if (params.forceEnable) {
      await prisma.ticket.update({
        where: { id: ticket.id },
        data: { githubBranchEnabled: true },
      });
    } else {
      return { skipped: true, disabled: true };
    }
  }

  const existingLink = ticket.branches[0] ?? null;
  if (existingLink && existingLink.branch.provisioningStatus === "ACTIVE") {
    return {
      branch: existingLink.branch,
      ticketBranch: existingLink,
      alreadyProvisioned: true,
    };
  }

  const branchName =
    existingLink?.branch.name || sanitizeBranchName(ticket.key, ticket.title);

  if (!repo || repo.provisioningStatus !== "ACTIVE" || !repo.owner || !repo.htmlUrl) {
    await recordJob({
      idempotencyKey: `branch:${ticket.id}`,
      type: "PROVISION_BRANCH",
      status: "PENDING",
      projectId: params.projectId,
      ticketId: ticket.id,
      lastError: "Project GitHub repository is not provisioned yet.",
    });
    return {
      pending: true,
      branchName,
      error: "Project GitHub repository is not provisioned yet.",
    };
  }

  const auth = await resolveProjectGitHubAuth({
    projectId: params.projectId,
    actorUserId: params.actorUserId,
    existingConnectionId: repo.connectionId,
  });

  if (!auth) {
    const msg =
      "Project owner GitHub account is not connected. Connect GitHub in Settings → Integrations.";
    await recordJob({
      idempotencyKey: `branch:${ticket.id}`,
      type: "PROVISION_BRANCH",
      status: "PENDING",
      projectId: params.projectId,
      ticketId: ticket.id,
      lastError: msg,
    });
    return {
      pending: true,
      branchName,
      error: msg,
    };
  }

  const baseBranch = repo.defaultBranch || auth.defaultBaseBranch || "main";

  try {
    const ghBranch = await createOrGetBranch({
      owner: repo.owner,
      repo: repo.name,
      branchName,
      baseBranch,
      token: auth.token,
    });

    const branchUrl = `${repo.htmlUrl}/tree/${encodeURIComponent(branchName)}`;

    const vcsBranch = await prisma.vcsBranch.upsert({
      where: {
        repositoryId_name: {
          repositoryId: repo.id,
          name: branchName,
        },
      },
      create: {
        repositoryId: repo.id,
        name: branchName,
        url: branchUrl,
        baseBranch,
        lastCommitSha: ghBranch.sha,
        provisioningStatus: "ACTIVE",
        lastSyncedAt: new Date(),
        lastError: null,
      },
      update: {
        url: branchUrl,
        baseBranch,
        lastCommitSha: ghBranch.sha,
        provisioningStatus: "ACTIVE",
        lastSyncedAt: new Date(),
        lastError: null,
      },
    });

    const ticketBranch = await prisma.ticketBranch.upsert({
      where: {
        ticketId_branchId: {
          ticketId: ticket.id,
          branchId: vcsBranch.id,
        },
      },
      create: {
        ticketId: ticket.id,
        branchId: vcsBranch.id,
        createdByUserId: params.actorUserId,
        assignedDeveloperId: ticket.assigneeId,
      },
      update: {
        lastSyncedAt: new Date(),
      },
    });

    await recordJob({
      idempotencyKey: `branch:${ticket.id}`,
      type: "PROVISION_BRANCH",
      status: "COMPLETED",
      projectId: params.projectId,
      ticketId: ticket.id,
    });

    await prisma.activityLog.create({
      data: {
        action: "GITHUB_BRANCH_PROVISIONED",
        details: { branchName, baseBranch, sha: ghBranch.sha },
        projectId: params.projectId,
        ticketId: ticket.id,
        userId: params.actorUserId,
      },
    });

    await createNotification({
      userId: params.actorUserId,
      type: "BRANCH_PROVISIONED",
      title: `Branch created for ${ticket.key}`,
      message: `GitHub branch ${branchName} created from ${baseBranch}.`,
      link: `/projects/${params.projectId}/tickets/${ticket.id}`,
      metadata: {
        projectId: params.projectId,
        ticketId: ticket.id,
        branchName,
      },
    });

    return { branch: vcsBranch, ticketBranch };
  } catch (err) {
    const errorMessage =
      err instanceof GitHubApiError
        ? `GitHub API (${err.status}): ${err.message}`
        : err instanceof Error
          ? err.message
          : "Branch creation failed.";

    const branchUrl = `${repo.htmlUrl}/tree/${encodeURIComponent(branchName)}`;
    const vcsBranch = await prisma.vcsBranch.upsert({
      where: {
        repositoryId_name: {
          repositoryId: repo.id,
          name: branchName,
        },
      },
      create: {
        repositoryId: repo.id,
        name: branchName,
        url: branchUrl,
        baseBranch,
        provisioningStatus: "FAILED",
        lastError: errorMessage,
      },
      update: {
        provisioningStatus: "FAILED",
        lastError: errorMessage,
      },
    });

    const ticketBranch = await prisma.ticketBranch.upsert({
      where: {
        ticketId_branchId: {
          ticketId: ticket.id,
          branchId: vcsBranch.id,
        },
      },
      create: {
        ticketId: ticket.id,
        branchId: vcsBranch.id,
        createdByUserId: params.actorUserId,
      },
      update: {},
    });

    await recordJob({
      idempotencyKey: `branch:${ticket.id}`,
      type: "PROVISION_BRANCH",
      status: "FAILED",
      projectId: params.projectId,
      ticketId: ticket.id,
      lastError: errorMessage,
    });

    await createNotification({
      userId: params.actorUserId,
      type: "BRANCH_PROVISIONING_FAILED",
      title: `Branch creation failed for ${ticket.key}`,
      message: errorMessage,
      link: `/projects/${params.projectId}/tickets/${ticket.id}`,
      metadata: { projectId: params.projectId, ticketId: ticket.id },
    });

    return { branch: vcsBranch, ticketBranch, error: errorMessage };
  }
}

// ------------------------------------------------
// PHASE 5 & 6: CLAIM, REASSIGN, AND RELEASE BRANCH PERMISSIONS
// ------------------------------------------------

export async function syncTicketBranchPermissions(params: {
  projectId: string;
  ticketId: string;
  previousAssigneeId: string | null;
  newAssigneeId: string | null;
  actorUserId: string;
}) {
  const ticket = await prisma.ticket.findFirst({
    where: { id: params.ticketId, projectId: params.projectId },
    include: {
      project: { select: { githubSyncEnabled: true } },
      branches: {
        include: {
          branch: {
            include: { repository: true },
          },
        },
      },
    },
  });

  if (!ticket) {
    return { error: "Ticket not found." };
  }

  if (!ticket.project.githubSyncEnabled || !ticket.githubBranchEnabled) {
    return { status: "DISABLED" as const, skipped: true };
  }

  // Ensure branch exists/provisioned if assigning a developer
  let link = ticket.branches[0] ?? null;
  if (!link || link.branch.provisioningStatus !== "ACTIVE") {
    const branchResult = await provisionTicketBranch({
      projectId: params.projectId,
      ticketId: params.ticketId,
      actorUserId: params.actorUserId,
    });
    if ("ticketBranch" in branchResult && branchResult.ticketBranch) {
      const refreshed = await prisma.ticketBranch.findUnique({
        where: { id: branchResult.ticketBranch.id },
        include: { branch: { include: { repository: true } } },
      });
      if (refreshed) link = refreshed;
    }
  }

  if (!link) {
    return {
      status: "PENDING" as const,
      error: "Ticket branch has not been provisioned yet.",
    };
  }

  const repo = link.branch.repository;
  const auth = await resolveProjectGitHubAuth({
    projectId: params.projectId,
    actorUserId: params.actorUserId,
    existingConnectionId: repo.connectionId,
  });
  const teamLeadIds = await getProjectTeamLeadIds(params.projectId);

  // STEP A: Revoke previous assignee FIRST
  if (
    params.previousAssigneeId &&
    params.previousAssigneeId !== params.newAssigneeId
  ) {
    let revokeError: string | null = null;
    if (auth && repo.owner) {
      try {
        if (link.githubRulesetId === "branch-protection") {
          await deleteBranchUserProtection({
            owner: repo.owner,
            repo: repo.name,
            branchName: link.branch.name,
            token: auth.token,
          });
        } else if (link.githubRulesetId) {
          await deleteBranchRuleset({
            owner: repo.owner,
            repo: repo.name,
            rulesetId: link.githubRulesetId,
            token: auth.token,
          });
        }

        // If previous developer has no other assigned tickets in this project and isn't the repo owner, remove collaborator write access
        const isRepoOwner =
          auth.mode === "PERSONAL" &&
          auth.ownerUserId === params.previousAssigneeId;

        if (!isRepoOwner) {
          const otherActiveCount = await prisma.ticket.count({
            where: {
              projectId: params.projectId,
              assigneeId: params.previousAssigneeId,
              id: { not: ticket.id },
              status: { notIn: ["DONE", "CANCELLED"] },
            },
          });

          if (otherActiveCount === 0) {
            const prevConn = await prisma.vcsConnection.findFirst({
              where: {
                ownerUserId: params.previousAssigneeId,
                provider: "GITHUB",
              },
              select: { accountLogin: true },
            });
            if (prevConn) {
              await removeRepoCollaborator({
                owner: repo.owner,
                repo: repo.name,
                username: prevConn.accountLogin,
                token: auth.token,
              });
            }
          }
        }
      } catch (err) {
        revokeError =
          err instanceof Error
            ? err.message
            : "Failed to revoke previous GitHub branch access.";
      }
    }

    await prisma.ticketBranch.update({
      where: { id: link.id },
      data: {
        assignedDeveloperId: params.newAssigneeId,
        permissionStatus: params.newAssigneeId ? "PENDING" : "REVOKED",
        permissionRevokedAt: new Date(),
        ...( !params.newAssigneeId ? { githubRulesetId: null } : {} ),
        permissionError: revokeError,
        lastSyncedAt: new Date(),
      },
    });

    await prisma.activityLog.create({
      data: {
        action: "GITHUB_BRANCH_ACCESS_REVOKED",
        details: {
          revokedUserId: params.previousAssigneeId,
          branchName: link.branch.name,
          error: revokeError,
        },
        projectId: params.projectId,
        ticketId: ticket.id,
        userId: params.actorUserId,
      },
    });

    await createNotification({
      userId: params.previousAssigneeId,
      type: "BRANCH_ACCESS_REVOKED",
      title: `Branch access revoked for ${ticket.key}`,
      message: `Write access to branch ${link.branch.name} has been revoked.`,
      link: `/projects/${params.projectId}/tickets/${ticket.id}`,
      metadata: { projectId: params.projectId, ticketId: ticket.id },
    });

    if (revokeError) {
      await recordJob({
        idempotencyKey: `revoke:${ticket.id}:${params.previousAssigneeId}`,
        type: "REVOKE_BRANCH_ACCESS",
        status: "FAILED",
        projectId: params.projectId,
        ticketId: ticket.id,
        targetUserId: params.previousAssigneeId,
        lastError: revokeError,
      });
      return { status: "FAILED" as const, error: revokeError };
    }
  }

  // If ticket was released (no new assignee), we are done after revocation
  if (!params.newAssigneeId) {
    return { status: "REVOKED" as const };
  }

  // STEP B: Grant write access to the new assignee
  const devConn = await prisma.vcsConnection.findFirst({
    where: {
      ownerUserId: params.newAssigneeId,
      provider: "GITHUB",
      status: "CONNECTED",
    },
  });

  if (!devConn) {
    const msg =
      "Assigned developer has not connected their verified GitHub account. Ask them to link GitHub in Settings → Integrations, then retry.";
    await prisma.ticketBranch.update({
      where: { id: link.id },
      data: {
        assignedDeveloperId: params.newAssigneeId,
        permissionStatus: "PENDING",
        permissionError: msg,
        lastSyncedAt: new Date(),
      },
    });

    await createNotification({
      userId: params.newAssigneeId,
      type: "BRANCH_ACCESS_FAILED",
      title: `Connect GitHub to push to ${ticket.key}`,
      message: msg,
      link: `/settings?tab=integrations`,
      metadata: { projectId: params.projectId, ticketId: ticket.id },
    });

    return { status: "PENDING" as const, error: msg };
  }

  if (!auth || !repo.owner || link.branch.provisioningStatus !== "ACTIVE") {
    const msg =
      "Project repository or ticket branch is not active yet. Ensure the project owner connected GitHub in Settings → Integrations, then retry.";
    await prisma.ticketBranch.update({
      where: { id: link.id },
      data: {
        assignedDeveloperId: params.newAssigneeId,
        permissionStatus: "PENDING",
        permissionError: msg,
        lastSyncedAt: new Date(),
      },
    });
    await recordJob({
      idempotencyKey: `grant:${ticket.id}:${params.newAssigneeId}`,
      type: "GRANT_BRANCH_ACCESS",
      status: "PENDING",
      projectId: params.projectId,
      ticketId: ticket.id,
      targetUserId: params.newAssigneeId,
      lastError: msg,
    });
    return { status: "PENDING" as const, error: msg };
  }

  try {
    const isOwnerSelf =
      repo.owner.toLowerCase() === devConn.accountLogin.toLowerCase();

    // 1. Add assignee as push collaborator unless they already own the repo
    if (!isOwnerSelf) {
      await addRepoCollaborator({
        owner: repo.owner,
        repo: repo.name,
        username: devConn.accountLogin,
        permission: "push",
        token: auth.token,
      });

      // Automatically accept the repository collaborator invitation using the developer's token if stored
      if (devConn.accessTokenEncrypted) {
        try {
          const devToken = decryptSecret(devConn.accessTokenEncrypted);
          await acceptRepositoryInvitations({
            owner: repo.owner,
            repo: repo.name,
            developerToken: devToken,
          });
        } catch {
          // Invitation acceptance falls back to user's GitHub email/notification
        }
      }
    }

    // 2. Enforce branch-specific push restriction where GitHub supports it (Organization repos on supported plans)
    let protectionMode: string | null = null;
    let infoNote: string | null = null;
    try {
      await upsertBranchUserProtection({
        owner: repo.owner,
        repo: repo.name,
        branchName: link.branch.name,
        allowedUsers: [devConn.accountLogin],
        token: auth.token,
      });
      protectionMode = "branch-protection";
    } catch (protErr) {
      // Personal repositories & GitHub Free private repos reject per-branch user restrictions cleanly
      if (protErr instanceof GitHubApiError && (protErr.status === 403 || protErr.status === 404 || protErr.status === 422)) {
        infoNote = isOwnerSelf
          ? `Repository owner @${devConn.accountLogin} has full push access to ${link.branch.name}.`
          : `Collaborator push access granted for @${devConn.accountLogin} on ${repo.fullName}. Note: GitHub restricts per-branch user locks to Organization repositories on supported plans; write access on personal repos is managed via ticket claim & release.`;
      } else {
        throw protErr;
      }
    }

    await prisma.ticketBranch.update({
      where: { id: link.id },
      data: {
        assignedDeveloperId: params.newAssigneeId,
        permissionStatus: "ACTIVE",
        githubRulesetId: protectionMode,
        permissionGrantedAt: new Date(),
        permissionError: infoNote,
        lastSyncedAt: new Date(),
      },
    });

    await recordJob({
      idempotencyKey: `grant:${ticket.id}:${params.newAssigneeId}`,
      type: "GRANT_BRANCH_ACCESS",
      status: "COMPLETED",
      projectId: params.projectId,
      ticketId: ticket.id,
      targetUserId: params.newAssigneeId,
    });

    await prisma.activityLog.create({
      data: {
        action: "GITHUB_BRANCH_ACCESS_GRANTED",
        details: {
          githubLogin: devConn.accountLogin,
          branchName: link.branch.name,
          protectionMode: protectionMode ?? "collaborator-push",
        },
        projectId: params.projectId,
        ticketId: ticket.id,
        userId: params.actorUserId,
      },
    });

    await createNotification({
      userId: params.newAssigneeId,
      type: "BRANCH_ACCESS_GRANTED",
      title: `Branch access active for ${ticket.key}`,
      message: `Write access granted to @${devConn.accountLogin} on ${link.branch.name}.`,
      link: `/projects/${params.projectId}/tickets/${ticket.id}`,
      metadata: {
        projectId: params.projectId,
        ticketId: ticket.id,
        branchName: link.branch.name,
      },
    });

    return {
      status: "ACTIVE" as const,
      protectionMode: protectionMode ?? "collaborator-push",
      note: infoNote,
    };
  } catch (err) {
    const errorMessage =
      err instanceof GitHubApiError && err.isPlanLimitation
        ? `GitHub plan limitation (${err.status}): ${err.message}. Private repository branch rulesets require GitHub Pro, Team, or Enterprise Cloud.`
        : err instanceof GitHubApiError
          ? `GitHub API (${err.status}): ${err.message}`
          : err instanceof Error
            ? err.message
            : "Branch permission provisioning failed.";

    await prisma.ticketBranch.update({
      where: { id: link.id },
      data: {
        assignedDeveloperId: params.newAssigneeId,
        permissionStatus: "FAILED",
        permissionError: errorMessage,
        lastSyncedAt: new Date(),
      },
    });

    await recordJob({
      idempotencyKey: `grant:${ticket.id}:${params.newAssigneeId}`,
      type: "GRANT_BRANCH_ACCESS",
      status: "FAILED",
      projectId: params.projectId,
      ticketId: ticket.id,
      targetUserId: params.newAssigneeId,
      lastError: errorMessage,
    });

    const notifyUserIds = Array.from(
      new Set([params.newAssigneeId, ...teamLeadIds])
    );
    await Promise.all(
      notifyUserIds.map((uid) =>
        createNotification({
          userId: uid,
          type: "BRANCH_ACCESS_FAILED",
          title: `Branch access failed for ${ticket.key}`,
          message: errorMessage,
          link: `/projects/${params.projectId}/tickets/${ticket.id}`,
          metadata: { projectId: params.projectId, ticketId: ticket.id },
        })
      )
    );

    return { status: "FAILED" as const, error: errorMessage };
  }
}

export async function getProjectGitHubIntegration(
  projectId: string,
  userId: string
) {
  const member = await prisma.projectMember.findUnique({
    where: { userId_projectId: { userId, projectId } },
  });
  if (!member) {
    return { error: "You are not a member of this project.", status: 403 as const };
  }

  const [projectRow, repo, jobs, platformCfg] = await Promise.all([
    prisma.project.findUnique({
      where: { id: projectId },
      select: { githubSyncEnabled: true },
    }),
    prisma.vcsRepository.findUnique({
      where: { projectId },
      include: {
        branches: { orderBy: { createdAt: "desc" }, take: 25 },
        pullRequests: { orderBy: { updatedAt: "desc" }, take: 15 },
      },
    }),
    prisma.vcsSyncJob.findMany({
      where: { projectId },
      orderBy: { updatedAt: "desc" },
      take: 15,
    }),
    prisma.platformVcsConfig.findUnique({
      where: { provider: "GITHUB" },
      select: {
        status: true,
        organization: true,
        defaultVisibility: true,
        allowVisibilityChoice: true,
        defaultBaseBranch: true,
      },
    }),
  ]);

  return {
    githubSyncEnabled: projectRow?.githubSyncEnabled ?? false,
    repository: repo,
    syncJobs: jobs,
    platformStatus: platformCfg?.status ?? "DISCONNECTED",
    platformDefaults: platformCfg,
  };
}

export async function getTicketGitHubIntegration(
  projectId: string,
  ticketId: string,
  userId: string
) {
  const member = await prisma.projectMember.findUnique({
    where: { userId_projectId: { userId, projectId } },
  });
  if (!member) {
    return { error: "You are not a member of this project.", status: 403 as const };
  }

  const ticket = await prisma.ticket.findFirst({
    where: { id: ticketId, projectId },
    include: {
      project: { select: { githubSyncEnabled: true } },
      assignee: { select: { id: true, name: true, email: true } },
      branches: {
        include: {
          branch: {
            include: {
              repository: {
                select: {
                  id: true,
                  name: true,
                  fullName: true,
                  htmlUrl: true,
                  defaultBranch: true,
                  provisioningStatus: true,
                },
              },
            },
          },
        },
      },
      pullRequests: {
        include: {
          reviews: {
            orderBy: { createdAt: "desc" },
          },
        },
        orderBy: { updatedAt: "desc" },
      },
      commits: {
        orderBy: { committedAt: "desc" },
        take: 25,
      },
    },
  });

  if (!ticket) {
    return { error: "Ticket not found.", status: 404 as const };
  }

  const assigneeGitHub = ticket.assigneeId
    ? await prisma.vcsConnection.findFirst({
        where: {
          ownerUserId: ticket.assigneeId,
          provider: "GITHUB",
        },
        select: {
          accountLogin: true,
          avatarUrl: true,
          status: true,
        },
      })
    : null;

  return {
    githubSyncEnabled: ticket.project.githubSyncEnabled,
    githubBranchEnabled: ticket.githubBranchEnabled,
    ticketId: ticket.id,
    ticketKey: ticket.key,
    branches: ticket.branches,
    pullRequests: ticket.pullRequests,
    commits: ticket.commits,
    assigneeGitHub,
  };
}

export async function updateProjectGitHubSettings(params: {
  projectId: string;
  actorUserId: string;
  githubSyncEnabled?: boolean;
  defaultBranch?: string;
  branchNamingPattern?: string;
}) {
  const membership = await prisma.projectMember.findUnique({
    where: {
      userId_projectId: {
        userId: params.actorUserId,
        projectId: params.projectId,
      },
    },
  });

  if (!membership || membership.role !== "TEAM_LEAD") {
    return {
      error: "Only Team Leads can update repository integration settings.",
      status: 403 as const,
    };
  }

  let githubSyncEnabled: boolean | undefined;
  if (typeof params.githubSyncEnabled === "boolean") {
    const updatedProj = await prisma.project.update({
      where: { id: params.projectId },
      data: { githubSyncEnabled: params.githubSyncEnabled },
      select: { githubSyncEnabled: true },
    });
    githubSyncEnabled = updatedProj.githubSyncEnabled;
  }

  const repo = await prisma.vcsRepository.findUnique({
    where: { projectId: params.projectId },
  });

  if (!repo) {
    if (typeof params.githubSyncEnabled === "boolean") {
      return { repository: null, githubSyncEnabled };
    }
    return {
      error: "No GitHub repository record exists for this project yet.",
      status: 404 as const,
    };
  }

  const updated = await prisma.vcsRepository.update({
    where: { id: repo.id },
    data: {
      ...(params.defaultBranch?.trim()
        ? { defaultBranch: params.defaultBranch.trim() }
        : {}),
      ...(params.branchNamingPattern?.trim()
        ? { branchNamingPattern: params.branchNamingPattern.trim() }
        : {}),
      lastSyncedAt: new Date(),
    },
  });

  return { repository: updated, githubSyncEnabled };
}
