import { prisma } from "@/lib/prisma";
import { verifyGitHubWebhookSignature } from "@/lib/crypto";
import { getPlatformWebhookSecret } from "@/services/github-config.service";
import { createNotifications } from "@/services/notification.service";
import type { Prisma, ReviewState } from "@/generated/prisma/client";

function extractTicketKeysFromText(...texts: Array<string | null | undefined>): string[] {
  const keys = new Set<string>();
  const regex = /\b([A-Z][A-Z0-9]{1,9}-\d+)\b/gi;
  for (const text of texts) {
    if (!text) continue;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      keys.add(match[1].toUpperCase());
    }
  }
  return Array.from(keys);
}

async function resolveTicketIdForEvent(params: {
  projectId: string;
  repositoryId: string;
  branchName?: string | null;
  texts?: Array<string | null | undefined>;
}): Promise<string | null> {
  // 1. Direct TicketBranch association by branch name
  if (params.branchName) {
    const branchLink = await prisma.ticketBranch.findFirst({
      where: {
        branch: {
          repositoryId: params.repositoryId,
          name: params.branchName,
        },
      },
      select: { ticketId: true },
    });
    if (branchLink) return branchLink.ticketId;
  }

  // 2. Match ticket key pattern (e.g. BV-12) in branch name, PR title, description, or commit messages
  const candidateKeys = extractTicketKeysFromText(
    params.branchName,
    ...(params.texts ?? [])
  );
  if (candidateKeys.length === 0) return null;

  const ticket = await prisma.ticket.findFirst({
    where: {
      projectId: params.projectId,
      key: { in: candidateKeys },
    },
    select: { id: true },
  });

  return ticket?.id ?? null;
}

async function getTeamLeadIds(projectId: string): Promise<string[]> {
  const leads = await prisma.projectMember.findMany({
    where: { projectId, role: "TEAM_LEAD" },
    select: { userId: true },
  });
  return leads.map((l) => l.userId);
}

function mapGitHubReviewState(raw: string | undefined): ReviewState {
  switch ((raw || "").toLowerCase()) {
    case "approved":
      return "APPROVED";
    case "changes_requested":
      return "CHANGES_REQUESTED";
    case "commented":
      return "COMMENTED";
    case "dismissed":
      return "DISMISSED";
    default:
      return "PENDING";
  }
}

export async function processGitHubWebhook(params: {
  deliveryId: string;
  eventType: string;
  signatureHeader: string | null;
  rawBody: string;
}) {
  const { secret, configId } = await getPlatformWebhookSecret();
  if (!secret) {
    return {
      status: 503 as const,
      error: "GitHub webhook secret is not configured on this platform.",
    };
  }

  if (
    !verifyGitHubWebhookSignature(
      params.rawBody,
      params.signatureHeader,
      secret
    )
  ) {
    return {
      status: 401 as const,
      error: "Invalid GitHub webhook signature.",
    };
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(params.rawBody) as Record<string, unknown>;
  } catch {
    return {
      status: 400 as const,
      error: "Invalid JSON webhook payload.",
    };
  }

  // Idempotency check by (provider, deliveryId)
  const existingEvent = await prisma.vcsWebhookEvent.findUnique({
    where: {
      provider_deliveryId: {
        provider: "GITHUB",
        deliveryId: params.deliveryId,
      },
    },
  });

  if (existingEvent && existingEvent.status === "PROCESSED") {
    return {
      status: 200 as const,
      duplicate: true,
      message: "Webhook delivery already processed.",
    };
  }

  const repoObj = payload.repository as
    | {
        id?: number | string;
        full_name?: string;
        name?: string;
        html_url?: string;
        default_branch?: string;
      }
    | undefined;

  const repository = repoObj
    ? await prisma.vcsRepository.findFirst({
        where: {
          OR: [
            ...(repoObj.id ? [{ externalRepoId: String(repoObj.id) }] : []),
            ...(repoObj.full_name ? [{ fullName: repoObj.full_name }] : []),
          ],
        },
        include: {
          project: {
            select: { id: true, name: true, projectKey: true },
          },
        },
      })
    : null;

  const platformConfigId = configId;

  // Persist compact event record first so failed retries remain traceable
  const compactSummary = {
    action: typeof payload.action === "string" ? payload.action : null,
    ref: typeof payload.ref === "string" ? payload.ref : null,
    repositoryFullName: repoObj?.full_name ?? null,
    sender:
      typeof (payload.sender as { login?: string } | undefined)?.login ===
      "string"
        ? (payload.sender as { login: string }).login
        : null,
  };

  const eventRecord = existingEvent
    ? await prisma.vcsWebhookEvent.update({
        where: { id: existingEvent.id },
        data: {
          repositoryId: repository?.id ?? existingEvent.repositoryId,
          platformConfigId: platformConfigId ?? existingEvent.platformConfigId,
          status: "RECEIVED",
          errorMessage: null,
        },
      })
    : await prisma.vcsWebhookEvent.create({
        data: {
          provider: "GITHUB",
          deliveryId: params.deliveryId,
          eventType: params.eventType,
          repositoryId: repository?.id ?? null,
          platformConfigId: platformConfigId ?? null,
          payload: compactSummary as Prisma.InputJsonValue,
          status: "RECEIVED",
        },
      });

  try {
    if (params.eventType === "installation") {
      const action = typeof payload.action === "string" ? payload.action : "";
      if (action === "deleted" || action === "suspend") {
        await prisma.platformVcsConfig.updateMany({
          where: { provider: "GITHUB" },
          data: {
            status: action === "deleted" ? "DISCONNECTED" : "ERROR",
            lastError: `GitHub App installation ${action} by ${compactSummary.sender ?? "GitHub"}.`,
          },
        });
      } else if (action === "unsuspend" || action === "created") {
        const inst = payload.installation as { id?: number } | undefined;
        await prisma.platformVcsConfig.updateMany({
          where: { provider: "GITHUB" },
          data: {
            status: "CONNECTED",
            lastError: null,
            ...(inst?.id ? { installationId: String(inst.id) } : {}),
            lastVerifiedAt: new Date(),
          },
        });
      }
    } else if (params.eventType === "installation_repositories") {
      const removed = Array.isArray(payload.repositories_removed)
        ? (payload.repositories_removed as Array<{
            id?: number;
            full_name?: string;
          }>)
        : [];
      for (const r of removed) {
        await prisma.vcsRepository.updateMany({
          where: {
            OR: [
              ...(r.id ? [{ externalRepoId: String(r.id) }] : []),
              ...(r.full_name ? [{ fullName: r.full_name }] : []),
            ],
          },
          data: {
            provisioningStatus: "REVOKED",
            lastError: "Repository removed from GitHub App installation.",
            lastSyncedAt: new Date(),
          },
        });
      }
    } else if (repository) {
      if (params.eventType === "push") {
        await handlePushEvent(repository, payload);
      } else if (params.eventType === "pull_request") {
        await handlePullRequestEvent(repository, payload);
      } else if (params.eventType === "pull_request_review") {
        await handlePullRequestReviewEvent(repository, payload);
      } else if (params.eventType === "create" || params.eventType === "delete") {
        await handleBranchRefEvent(repository, params.eventType, payload);
      }
    }

    await prisma.vcsWebhookEvent.update({
      where: { id: eventRecord.id },
      data: {
        status: "PROCESSED",
        processedAt: new Date(),
        errorMessage: null,
      },
    });

    return {
      status: 200 as const,
      duplicate: false,
      message: "Webhook processed successfully.",
    };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Webhook processing failed.";
    await prisma.vcsWebhookEvent.update({
      where: { id: eventRecord.id },
      data: {
        status: "FAILED",
        errorMessage: message,
      },
    });

    return {
      status: 500 as const,
      error: message,
    };
  }
}

type RepoContext = {
  id: string;
  projectId: string;
  fullName: string;
  htmlUrl: string | null;
  defaultBranch: string | null;
  project: { id: string; name: string; projectKey: string };
};

async function handlePushEvent(
  repository: RepoContext,
  payload: Record<string, unknown>
) {
  const ref = typeof payload.ref === "string" ? payload.ref : "";
  if (!ref.startsWith("refs/heads/")) return;

  const branchName = ref.replace(/^refs\/heads\//, "");
  const afterSha =
    typeof payload.after === "string" && !/^0+$/.test(payload.after)
      ? payload.after
      : null;

  const repoHtmlUrl =
    repository.htmlUrl ?? `https://github.com/${repository.fullName}`;

  const branch = await prisma.vcsBranch.upsert({
    where: {
      repositoryId_name: {
        repositoryId: repository.id,
        name: branchName,
      },
    },
    create: {
      repositoryId: repository.id,
      name: branchName,
      url: `${repoHtmlUrl}/tree/${encodeURIComponent(branchName)}`,
      baseBranch: repository.defaultBranch ?? "main",
      isDefault: branchName === (repository.defaultBranch ?? "main"),
      lastCommitSha: afterSha,
      provisioningStatus: "ACTIVE",
      lastSyncedAt: new Date(),
    },
    update: {
      ...(afterSha ? { lastCommitSha: afterSha } : {}),
      provisioningStatus: "ACTIVE",
      lastSyncedAt: new Date(),
    },
  });

  const commits = Array.isArray(payload.commits)
    ? (payload.commits as Array<{
        id?: string;
        message?: string;
        url?: string;
        timestamp?: string;
        author?: { email?: string; username?: string; name?: string };
      }>)
    : [];

  let syncedCount = 0;
  let primaryTicketId: string | null = await resolveTicketIdForEvent({
    projectId: repository.projectId,
    repositoryId: repository.id,
    branchName,
  });

  for (const commit of commits) {
    if (!commit.id) continue;
    const commitTicketId =
      (await resolveTicketIdForEvent({
        projectId: repository.projectId,
        repositoryId: repository.id,
        branchName,
        texts: [commit.message],
      })) ?? primaryTicketId;

    if (!primaryTicketId && commitTicketId) {
      primaryTicketId = commitTicketId;
    }

    await prisma.vcsCommit.upsert({
      where: {
        repositoryId_sha: {
          repositoryId: repository.id,
          sha: commit.id,
        },
      },
      create: {
        repositoryId: repository.id,
        branchId: branch.id,
        ticketId: commitTicketId,
        sha: commit.id,
        message: commit.message ?? "(no message)",
        authorLogin: commit.author?.username ?? commit.author?.name ?? null,
        authorEmail: commit.author?.email ?? null,
        url:
          commit.url ??
          `${repoHtmlUrl}/commit/${encodeURIComponent(commit.id)}`,
        committedAt: commit.timestamp ? new Date(commit.timestamp) : new Date(),
      },
      update: {
        branchId: branch.id,
        ...(commitTicketId ? { ticketId: commitTicketId } : {}),
      },
    });
    syncedCount++;
  }

  if (syncedCount > 0) {
    await prisma.activityLog.create({
      data: {
        action: "GITHUB_COMMITS_PUSHED",
        projectId: repository.projectId,
        ticketId: primaryTicketId,
        details: {
          branchName,
          commitCount: syncedCount,
          headSha: afterSha,
        },
      },
    });
  }
}

async function handlePullRequestEvent(
  repository: RepoContext,
  payload: Record<string, unknown>
) {
  const action = typeof payload.action === "string" ? payload.action : "";
  const pr = payload.pull_request as
    | {
        id?: number;
        number?: number;
        title?: string;
        body?: string | null;
        html_url?: string;
        state?: string;
        merged?: boolean;
        merged_at?: string | null;
        head?: { ref?: string };
        base?: { ref?: string };
        user?: { login?: string };
      }
    | undefined;

  if (!pr?.id || !pr.number) return;

  const sourceBranch = pr.head?.ref ?? "";
  const targetBranch = pr.base?.ref ?? repository.defaultBranch ?? "main";
  const isMerged = Boolean(pr.merged);
  const prState = isMerged
    ? "MERGED"
    : (pr.state || "").toLowerCase() === "closed"
      ? "CLOSED"
      : "OPEN";

  const ticketId = await resolveTicketIdForEvent({
    projectId: repository.projectId,
    repositoryId: repository.id,
    branchName: sourceBranch,
    texts: [pr.title, pr.body],
  });

  const savedPr = await prisma.vcsPullRequest.upsert({
    where: {
      repositoryId_externalPrId: {
        repositoryId: repository.id,
        externalPrId: String(pr.id),
      },
    },
    create: {
      repositoryId: repository.id,
      ticketId,
      externalPrId: String(pr.id),
      number: pr.number,
      title: pr.title ?? `PR #${pr.number}`,
      description: pr.body ?? null,
      url:
        pr.html_url ??
        `https://github.com/${repository.fullName}/pull/${pr.number}`,
      sourceBranch,
      targetBranch,
      state: prState,
      authorLogin: pr.user?.login ?? null,
      mergedAt: pr.merged_at ? new Date(pr.merged_at) : null,
      lastSyncedAt: new Date(),
    },
    update: {
      ...(ticketId ? { ticketId } : {}),
      title: pr.title ?? `PR #${pr.number}`,
      description: pr.body ?? null,
      url:
        pr.html_url ??
        `https://github.com/${repository.fullName}/pull/${pr.number}`,
      sourceBranch,
      targetBranch,
      state: prState,
      mergedAt: pr.merged_at ? new Date(pr.merged_at) : null,
      lastSyncedAt: new Date(),
    },
  });

  const leads = await getTeamLeadIds(repository.projectId);
  const ticket = ticketId
    ? await prisma.ticket.findUnique({
        where: { id: ticketId },
        select: { id: true, key: true, title: true, status: true, assigneeId: true },
      })
    : null;

  const link = ticketId
    ? `/projects/${repository.projectId}/tickets/${ticketId}`
    : `/projects/${repository.projectId}`;

  if (action === "opened" || action === "reopened") {
    await prisma.activityLog.create({
      data: {
        action: "PR_OPENED",
        projectId: repository.projectId,
        ticketId,
        details: {
          prNumber: savedPr.number,
          prTitle: savedPr.title,
          prUrl: savedPr.url,
          sourceBranch,
          targetBranch,
        },
      },
    });

    if (leads.length > 0) {
      await createNotifications(
        leads.map((leadId) => ({
          userId: leadId,
          type: "PR_CREATED",
          title: `PR #${savedPr.number} opened`,
          message: ticket
            ? `${pr.user?.login ?? "Developer"} opened PR #${savedPr.number} for ${ticket.key}: ${savedPr.title}`
            : `PR #${savedPr.number} opened on ${repository.fullName}: ${savedPr.title}`,
          link,
          metadata: {
            projectId: repository.projectId,
            ticketId,
            pullRequestId: savedPr.id,
          },
        }))
      );
    }
  } else if (action === "review_requested" && leads.length > 0) {
    await prisma.activityLog.create({
      data: {
        action: "PR_REVIEW_REQUESTED",
        projectId: repository.projectId,
        ticketId,
        details: {
          prNumber: savedPr.number,
          prUrl: savedPr.url,
        },
      },
    });

    await createNotifications(
      leads.map((leadId) => ({
        userId: leadId,
        type: "PR_REVIEWED",
        title: `Review requested on PR #${savedPr.number}`,
        message: `${savedPr.title} is ready for review.`,
        link,
        metadata: {
          projectId: repository.projectId,
          ticketId,
          pullRequestId: savedPr.id,
        },
      }))
    );
  } else if (action === "closed" && isMerged) {
    await prisma.activityLog.create({
      data: {
        action: "PR_MERGED",
        projectId: repository.projectId,
        ticketId,
        details: {
          prNumber: savedPr.number,
          prTitle: savedPr.title,
          prUrl: savedPr.url,
          targetBranch,
        },
      },
    });

    const recipients = new Set<string>(leads);
    if (ticket?.assigneeId) recipients.add(ticket.assigneeId);

    if (recipients.size > 0) {
      await createNotifications(
        Array.from(recipients).map((recipientId) => ({
          userId: recipientId,
          type: "PR_MERGED",
          title: `PR #${savedPr.number} merged`,
          message: ticket
            ? `${ticket.key} pull request merged into ${targetBranch}.`
            : `PR #${savedPr.number} merged into ${targetBranch}.`,
          link,
          metadata: {
            projectId: repository.projectId,
            ticketId,
            pullRequestId: savedPr.id,
          },
        }))
      );
    }

    // Complete linked ticket when PR merges into the repository's default branch
    const repoDefaultBranch = repository.defaultBranch ?? "main";
    if (
      ticket &&
      targetBranch === repoDefaultBranch &&
      ticket.status !== "DONE" &&
      ticket.status !== "CANCELLED"
    ) {
      await prisma.ticket.update({
        where: { id: ticket.id },
        data: { status: "DONE" },
      });

      await prisma.activityLog.create({
        data: {
          action: "TICKET_COMPLETED",
          projectId: repository.projectId,
          ticketId: ticket.id,
          details: {
            message: `${ticket.key} marked DONE after PR #${savedPr.number} merged into ${repoDefaultBranch}.`,
          },
        },
      });

      if (recipients.size > 0) {
        await createNotifications(
          Array.from(recipients).map((recipientId) => ({
            userId: recipientId,
            type: "TICKET_COMPLETED",
            title: `${ticket.key} completed`,
            message: `${ticket.key}: ${ticket.title} was completed by merging PR #${savedPr.number}.`,
            link,
            metadata: {
              projectId: repository.projectId,
              ticketId: ticket.id,
            },
          }))
        );
      }
    }
  }
}

async function handlePullRequestReviewEvent(
  repository: RepoContext,
  payload: Record<string, unknown>
) {
  const review = payload.review as
    | {
        state?: string;
        body?: string | null;
        submitted_at?: string | null;
        user?: { login?: string };
      }
    | undefined;
  const pr = payload.pull_request as
    | {
        id?: number;
        number?: number;
        title?: string;
        html_url?: string;
        state?: string;
        head?: { ref?: string };
        base?: { ref?: string };
      }
    | undefined;

  if (!review || !pr?.id || !pr.number) return;

  const reviewState = mapGitHubReviewState(review.state);
  const ticketId = await resolveTicketIdForEvent({
    projectId: repository.projectId,
    repositoryId: repository.id,
    branchName: pr.head?.ref,
    texts: [pr.title],
  });

  // Ensure PR exists even if review arrived before pull_request event
  const pullRequest = await prisma.vcsPullRequest.upsert({
    where: {
      repositoryId_externalPrId: {
        repositoryId: repository.id,
        externalPrId: String(pr.id),
      },
    },
    create: {
      repositoryId: repository.id,
      ticketId,
      externalPrId: String(pr.id),
      number: pr.number,
      title: pr.title ?? `PR #${pr.number}`,
      url:
        pr.html_url ??
        `https://github.com/${repository.fullName}/pull/${pr.number}`,
      sourceBranch: pr.head?.ref ?? "",
      targetBranch: pr.base?.ref ?? repository.defaultBranch ?? "main",
      state: (pr.state || "").toLowerCase() === "closed" ? "CLOSED" : "OPEN",
      reviewState,
      lastSyncedAt: new Date(),
    },
    update: {
      reviewState,
      lastSyncedAt: new Date(),
      ...(ticketId ? { ticketId } : {}),
    },
  });

  const reviewerLogin = review.user?.login ?? null;
  let reviewerUserId: string | null = null;
  if (reviewerLogin) {
    const conn = await prisma.vcsConnection.findFirst({
      where: {
        provider: "GITHUB",
        accountLogin: { equals: reviewerLogin, mode: "insensitive" },
      },
      select: { ownerUserId: true },
    });
    reviewerUserId = conn?.ownerUserId ?? null;
  }

  await prisma.vcsReview.create({
    data: {
      pullRequestId: pullRequest.id,
      reviewerUserId,
      externalReviewerLogin: reviewerLogin,
      state: reviewState,
      body: review.body ?? null,
      submittedAt: review.submitted_at
        ? new Date(review.submitted_at)
        : new Date(),
    },
  });

  const linkedTicket = pullRequest.ticketId
    ? await prisma.ticket.findUnique({
        where: { id: pullRequest.ticketId },
        select: { id: true, key: true, assigneeId: true },
      })
    : null;

  await prisma.activityLog.create({
    data: {
      action: "PR_REVIEWED",
      projectId: repository.projectId,
      ticketId: pullRequest.ticketId,
      userId: reviewerUserId,
      details: {
        prNumber: pullRequest.number,
        reviewState,
        reviewerLogin,
      },
    },
  });

  const recipients = new Set<string>(await getTeamLeadIds(repository.projectId));
  if (linkedTicket?.assigneeId) recipients.add(linkedTicket.assigneeId);

  if (recipients.size > 0) {
    const label =
      reviewState === "APPROVED"
        ? "approved"
        : reviewState === "CHANGES_REQUESTED"
          ? "requested changes on"
          : "commented on";

    await createNotifications(
      Array.from(recipients).map((recipientId) => ({
        userId: recipientId,
        type: "PR_REVIEWED",
        title: `PR #${pullRequest.number} ${label}`,
        message: `${reviewerLogin ?? "Reviewer"} ${label} PR #${pullRequest.number}: ${pullRequest.title}`,
        link: pullRequest.ticketId
          ? `/projects/${repository.projectId}/tickets/${pullRequest.ticketId}`
          : `/projects/${repository.projectId}`,
        metadata: {
          projectId: repository.projectId,
          ticketId: pullRequest.ticketId,
          pullRequestId: pullRequest.id,
          reviewState,
        },
      }))
    );
  }
}

async function handleBranchRefEvent(
  repository: RepoContext,
  eventType: string,
  payload: Record<string, unknown>
) {
  if (payload.ref_type !== "branch" || typeof payload.ref !== "string") return;
  const branchName = payload.ref;

  if (eventType === "create") {
    const repoHtmlUrl =
      repository.htmlUrl ?? `https://github.com/${repository.fullName}`;
    const branch = await prisma.vcsBranch.upsert({
      where: {
        repositoryId_name: {
          repositoryId: repository.id,
          name: branchName,
        },
      },
      create: {
        repositoryId: repository.id,
        name: branchName,
        url: `${repoHtmlUrl}/tree/${encodeURIComponent(branchName)}`,
        baseBranch: repository.defaultBranch ?? "main",
        provisioningStatus: "ACTIVE",
        lastSyncedAt: new Date(),
      },
      update: {
        provisioningStatus: "ACTIVE",
        lastSyncedAt: new Date(),
      },
    });

    const ticketId = await resolveTicketIdForEvent({
      projectId: repository.projectId,
      repositoryId: repository.id,
      branchName,
    });

    if (ticketId) {
      await prisma.ticketBranch.upsert({
        where: {
          ticketId_branchId: { ticketId, branchId: branch.id },
        },
        create: { ticketId, branchId: branch.id },
        update: { lastSyncedAt: new Date() },
      });
    }
  } else if (eventType === "delete") {
    const existingBranch = await prisma.vcsBranch.findUnique({
      where: {
        repositoryId_name: {
          repositoryId: repository.id,
          name: branchName,
        },
      },
    });

    if (existingBranch) {
      await prisma.vcsBranch.update({
        where: { id: existingBranch.id },
        data: {
          provisioningStatus: "REVOKED",
          isProtected: false,
          lastError: "Branch deleted on GitHub.",
          lastSyncedAt: new Date(),
        },
      });

      await prisma.ticketBranch.updateMany({
        where: { branchId: existingBranch.id },
        data: {
          permissionStatus: "REVOKED",
          permissionRevokedAt: new Date(),
          lastSyncedAt: new Date(),
        },
      });
    }
  }
}
