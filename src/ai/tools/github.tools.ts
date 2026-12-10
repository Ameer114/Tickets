import { z } from "zod";
import { tool } from "@langchain/core/tools";
import { prisma } from "@/lib/prisma";
import {
  getProjectGitHubIntegration,
  getTicketGitHubIntegration,
} from "@/services/github-provisioning.service";
import {
  getPlatformGitHubConfigPublic,
  getUserGitHubConnection,
} from "@/services/github-config.service";
import type { AgentContext } from "../middleware/auth-context";
import { toolFailure, toolSuccess } from "../utils/errors";
import { resolveUserProject, resolveUserTicket } from "./resolvers";
import type { AgentToolRegistration } from "./types";

export function buildGitHubTools(ctx: AgentContext): AgentToolRegistration[] {
  const getProjectRepositoryTool = tool(
    async ({ projectIdentifier }) => {
      const resolved = await resolveUserProject(ctx, projectIdentifier);
      if ("error" in resolved) {
        return JSON.stringify(toolFailure(resolved.error, "NOT_FOUND"));
      }
      const res = await getProjectGitHubIntegration(
        resolved.project.id,
        ctx.userId
      );
      if ("error" in res) {
        return JSON.stringify(
          toolFailure(res.error ?? "Access denied.", "FORBIDDEN")
        );
      }

      return JSON.stringify(
        toolSuccess(
          res.repository
            ? `Repository ${res.repository.fullName} is linked to ${resolved.project.projectKey}.`
            : `No GitHub repository linked to ${resolved.project.projectKey} yet.`,
          {
            kind: "repository",
            projectKey: resolved.project.projectKey,
            githubSyncEnabled: res.githubSyncEnabled,
            platformStatus: res.platformStatus,
            repository: res.repository
              ? {
                  id: res.repository.id,
                  name: res.repository.name,
                  fullName: res.repository.fullName,
                  htmlUrl: res.repository.htmlUrl,
                  defaultBranch: res.repository.defaultBranch,
                  visibility: res.repository.visibility,
                  provisioningStatus: res.repository.provisioningStatus,
                  lastSyncedAt: res.repository.lastSyncedAt,
                  branchCount: res.repository.branches.length,
                  pullRequestCount: res.repository.pullRequests.length,
                }
              : null,
          },
          "github_repo"
        )
      );
    },
    {
      name: "get_project_repository",
      description:
        "Get the GitHub repository linked to a project and its provisioning status.",
      schema: z.object({
        projectIdentifier: z.string().min(1),
      }),
    }
  );

  const getTicketBranchTool = tool(
    async ({ ticketIdentifier, projectIdentifier }) => {
      const resolved = await resolveUserTicket(
        ctx,
        ticketIdentifier,
        projectIdentifier
      );
      if ("error" in resolved) {
        return JSON.stringify(
          toolFailure(resolved.error, "NOT_FOUND", {
            candidates: resolved.candidates,
          })
        );
      }
      const res = await getTicketGitHubIntegration(
        resolved.ticket.projectId,
        resolved.ticket.id,
        ctx.userId
      );
      if ("error" in res) {
        return JSON.stringify(
          toolFailure(res.error ?? "Access denied.", "FORBIDDEN")
        );
      }

      const branches = res.branches.map((tb) => ({
        branchName: tb.branch.name,
        baseBranch: tb.branch.baseBranch,
        branchUrl: tb.branch.url,
        provisioningStatus: tb.branch.provisioningStatus,
        permissionStatus: tb.permissionStatus,
        permissionError: tb.permissionError,
        repositoryFullName: tb.branch.repository.fullName,
        repositoryUrl: tb.branch.repository.htmlUrl,
      }));

      return JSON.stringify(
        toolSuccess(
          branches.length > 0
            ? `Found ${branches.length} branch(es) for ${resolved.ticket.key}.`
            : `No GitHub branch provisioned for ${resolved.ticket.key}.`,
          {
            kind: "branches",
            ticketKey: resolved.ticket.key,
            githubBranchEnabled: res.githubBranchEnabled,
            assigneeGitHub: res.assigneeGitHub,
            branches,
          },
          "github_ticket"
        )
      );
    },
    {
      name: "get_ticket_branch",
      description:
        "Get GitHub branch name, URL, provisioning status, and branch write permission status for a ticket.",
      schema: z.object({
        ticketIdentifier: z.string().min(1),
        projectIdentifier: z.string().optional(),
      }),
    }
  );

  const getTicketPullRequestsTool = tool(
    async ({ ticketIdentifier, projectIdentifier }) => {
      const resolved = await resolveUserTicket(
        ctx,
        ticketIdentifier,
        projectIdentifier
      );
      if ("error" in resolved) {
        return JSON.stringify(
          toolFailure(resolved.error, "NOT_FOUND", {
            candidates: resolved.candidates,
          })
        );
      }
      const res = await getTicketGitHubIntegration(
        resolved.ticket.projectId,
        resolved.ticket.id,
        ctx.userId
      );
      if ("error" in res) {
        return JSON.stringify(
          toolFailure(res.error ?? "Access denied.", "FORBIDDEN")
        );
      }

      return JSON.stringify(
        toolSuccess(
          `Found ${res.pullRequests.length} pull request(s) for ${resolved.ticket.key}.`,
          {
            kind: "pull_requests",
            ticketKey: resolved.ticket.key,
            pullRequests: res.pullRequests.map((pr) => ({
              id: pr.id,
              prNumber: pr.number,
              title: pr.title,
              htmlUrl: pr.url,
              state: pr.state,
              reviewStatus: pr.reviewState,
              merged: Boolean(pr.mergedAt),
              mergedAt: pr.mergedAt,
              sourceBranch: pr.sourceBranch,
              targetBranch: pr.targetBranch,
              authorLogin: pr.authorLogin,
              reviews: pr.reviews.map((r) => ({
                reviewerLogin: r.externalReviewerLogin,
                state: r.state,
                submittedAt: r.submittedAt,
              })),
            })),
          },
          "github_ticket"
        )
      );
    },
    {
      name: "get_ticket_pull_requests",
      description: "Get all GitHub pull requests linked to a ticket.",
      schema: z.object({
        ticketIdentifier: z.string().min(1),
        projectIdentifier: z.string().optional(),
      }),
    }
  );

  const getPullRequestDetailsTool = tool(
    async ({ prNumber, projectIdentifier }) => {
      let projectFilter: { repository: { projectId: string } } | undefined;
      if (projectIdentifier?.trim()) {
        const resolved = await resolveUserProject(ctx, projectIdentifier);
        if ("error" in resolved) {
          return JSON.stringify(toolFailure(resolved.error, "NOT_FOUND"));
        }
        projectFilter = { repository: { projectId: resolved.project.id } };
      }

      const pr = await prisma.vcsPullRequest.findFirst({
        where: {
          number: prNumber,
          ...(projectFilter ?? {}),
          repository: {
            project: {
              members: { some: { userId: ctx.userId } },
            },
          },
        },
        include: {
          ticket: { select: { id: true, key: true, title: true } },
          repository: { select: { fullName: true, htmlUrl: true } },
          reviews: { orderBy: { createdAt: "desc" } },
        },
      });

      if (!pr) {
        return JSON.stringify(
          toolFailure(
            `Pull Request #${prNumber} not found in your projects.`,
            "NOT_FOUND"
          )
        );
      }

      return JSON.stringify(
        toolSuccess(
          `Loaded PR #${pr.number}: ${pr.title}.`,
          {
            kind: "pull_requests",
            ticketKey: pr.ticket?.key ?? null,
            pullRequests: [
              {
                id: pr.id,
                prNumber: pr.number,
                title: pr.title,
                htmlUrl: pr.url,
                state: pr.state,
                reviewStatus: pr.reviewState,
                merged: Boolean(pr.mergedAt),
                mergedAt: pr.mergedAt,
                sourceBranch: pr.sourceBranch,
                targetBranch: pr.targetBranch,
                authorLogin: pr.authorLogin,
                repositoryFullName: pr.repository.fullName,
                reviews: pr.reviews.map((r) => ({
                  reviewerLogin: r.externalReviewerLogin,
                  state: r.state,
                  submittedAt: r.submittedAt,
                })),
              },
            ],
          },
          "github_ticket"
        )
      );
    },
    {
      name: "get_pull_request_details",
      description:
        "Get details and review states of a specific Pull Request by PR number.",
      schema: z.object({
        prNumber: z.number().int().positive(),
        projectIdentifier: z.string().optional(),
      }),
    }
  );

  const getTicketCommitsTool = tool(
    async ({ ticketIdentifier, projectIdentifier }) => {
      const resolved = await resolveUserTicket(
        ctx,
        ticketIdentifier,
        projectIdentifier
      );
      if ("error" in resolved) {
        return JSON.stringify(
          toolFailure(resolved.error, "NOT_FOUND", {
            candidates: resolved.candidates,
          })
        );
      }
      const res = await getTicketGitHubIntegration(
        resolved.ticket.projectId,
        resolved.ticket.id,
        ctx.userId
      );
      if ("error" in res) {
        return JSON.stringify(
          toolFailure(res.error ?? "Access denied.", "FORBIDDEN")
        );
      }

      return JSON.stringify(
        toolSuccess(
          `Found ${res.commits.length} commit(s) associated with ${resolved.ticket.key}.`,
          {
            kind: "commits",
            ticketKey: resolved.ticket.key,
            commits: res.commits.map((c) => ({
              sha: c.sha,
              message: c.message,
              authorLogin: c.authorLogin,
              authorEmail: c.authorEmail,
              htmlUrl: c.url,
              committedAt: c.committedAt,
            })),
          },
          "github_ticket"
        )
      );
    },
    {
      name: "get_ticket_commits",
      description: "List GitHub commits linked to a ticket.",
      schema: z.object({
        ticketIdentifier: z.string().min(1),
        projectIdentifier: z.string().optional(),
      }),
    }
  );

  const getGitHubConnectionStatusTool = tool(
    async () => {
      const [userConn, platformCfg] = await Promise.all([
        getUserGitHubConnection(ctx.userId),
        getPlatformGitHubConfigPublic(),
      ]);

      return JSON.stringify(
        toolSuccess(
          userConn.connected
            ? `Your GitHub account (@${userConn.connection?.accountLogin}) is connected.`
            : "Your personal GitHub account is not connected yet.",
          {
            kind: "connection",
            userConnected: userConn.connected,
            oauthConfigured: userConn.oauthConfigured,
            accountLogin: userConn.connection?.accountLogin ?? null,
            avatarUrl: userConn.connection?.avatarUrl ?? null,
            connectionStatus: userConn.connection?.status ?? "DISCONNECTED",
            platformStatus: platformCfg.status,
            platformOrganization: platformCfg.organization,
          },
          "github_connection"
        )
      );
    },
    {
      name: "get_github_connection_status",
      description:
        "Check whether the user's GitHub account and platform GitHub App integration are connected (returns safe status only, never credentials).",
      schema: z.object({}),
    }
  );

  return [
    { tool: getProjectRepositoryTool, requiresApproval: false },
    { tool: getTicketBranchTool, requiresApproval: false },
    { tool: getTicketPullRequestsTool, requiresApproval: false },
    { tool: getPullRequestDetailsTool, requiresApproval: false },
    { tool: getTicketCommitsTool, requiresApproval: false },
    { tool: getGitHubConnectionStatusTool, requiresApproval: false },
  ];
}
