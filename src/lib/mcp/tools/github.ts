import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  getProjectGitHubIntegration,
  getTicketGitHubIntegration,
} from "@/services/github-provisioning.service";
import type { McpContext } from "../context";
import { mcpToolError, mcpToolSuccess } from "../errors";
import { resolveAuthorizedProject, resolveAuthorizedTicket } from "../resolvers";
import { checkToolScopes } from "../security/authorize";

export function registerGitHubTools(server: McpServer, ctx: McpContext) {
  server.registerTool(
    "get_repository_details",
    {
      title: "Get Repository Details",
      description:
        "Get details and provisioning status of the GitHub repository linked to an accessible project.",
      inputSchema: z.object({
        projectIdentifier: z.string().min(1),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ projectIdentifier }) => {
      const scopeCheck = checkToolScopes(ctx, ["github:read"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      const resolved = await resolveAuthorizedProject(ctx, projectIdentifier);
      if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");

      const res = await getProjectGitHubIntegration(
        resolved.project.id,
        ctx.userId
      );
      if ("error" in res) {
        return mcpToolError(res.error ?? "Access denied.", "FORBIDDEN");
      }

      return mcpToolSuccess(
        res.repository
          ? `Repository ${res.repository.fullName} is connected.`
          : `No GitHub repository is linked to ${resolved.project.projectKey}.`,
        {
          projectKey: resolved.project.projectKey,
          githubSyncEnabled: res.githubSyncEnabled,
          platformStatus: res.platformStatus,
          repository: res.repository
            ? {
                name: res.repository.name,
                fullName: res.repository.fullName,
                htmlUrl: res.repository.htmlUrl,
                defaultBranch: res.repository.defaultBranch,
                visibility: res.repository.visibility,
                provisioningStatus: res.repository.provisioningStatus,
                branchCount: res.repository.branches.length,
                pullRequestCount: res.repository.pullRequests.length,
                lastSyncedAt: res.repository.lastSyncedAt,
              }
            : null,
        }
      );
    }
  );

  server.registerTool(
    "get_repository_activity",
    {
      title: "Get Repository Activity",
      description:
        "View recent GitHub branches, pull requests, and sync job states for an accessible project.",
      inputSchema: z.object({
        projectIdentifier: z.string().min(1),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ projectIdentifier }) => {
      const scopeCheck = checkToolScopes(ctx, ["github:read"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      const resolved = await resolveAuthorizedProject(ctx, projectIdentifier);
      if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");

      const res = await getProjectGitHubIntegration(
        resolved.project.id,
        ctx.userId
      );
      if ("error" in res) {
        return mcpToolError(res.error ?? "Access denied.", "FORBIDDEN");
      }

      return mcpToolSuccess(
        `GitHub repository activity for ${resolved.project.projectKey}.`,
        {
          projectKey: resolved.project.projectKey,
          recentBranches: (res.repository?.branches ?? []).map((b) => ({
            name: b.name,
            baseBranch: b.baseBranch,
            url: b.url,
            provisioningStatus: b.provisioningStatus,
          })),
          recentPullRequests: (res.repository?.pullRequests ?? []).map((pr) => ({
            number: pr.number,
            title: pr.title,
            state: pr.state,
            reviewState: pr.reviewState,
            url: pr.url,
          })),
          recentSyncJobs: res.syncJobs.map((j) => ({
            type: j.type,
            status: j.status,
            attempts: j.attempts,
            updatedAt: j.updatedAt,
          })),
        }
      );
    }
  );

  server.registerTool(
    "get_ticket_branches",
    {
      title: "Get Ticket Branches",
      description:
        "Get GitHub branch information and branch write permission status linked to a ticket.",
      inputSchema: z.object({
        ticketIdentifier: z.string().min(1),
        projectIdentifier: z.string().optional(),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticketIdentifier, projectIdentifier }) => {
      const scopeCheck = checkToolScopes(ctx, ["github:read"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      const resolved = await resolveAuthorizedTicket(
        ctx,
        ticketIdentifier,
        projectIdentifier
      );
      if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");

      const res = await getTicketGitHubIntegration(
        resolved.ticket.projectId,
        resolved.ticket.id,
        ctx.userId
      );
      if ("error" in res) {
        return mcpToolError(res.error ?? "Access denied.", "FORBIDDEN");
      }

      return mcpToolSuccess(
        `Loaded ${res.branches.length} branch(es) for ${resolved.ticket.key}.`,
        {
          ticketKey: resolved.ticket.key,
          githubBranchEnabled: res.githubBranchEnabled,
          branches: res.branches.map((tb) => ({
            branchName: tb.branch.name,
            baseBranch: tb.branch.baseBranch,
            branchUrl: tb.branch.url,
            provisioningStatus: tb.branch.provisioningStatus,
            permissionStatus: tb.permissionStatus,
            repositoryFullName: tb.branch.repository.fullName,
          })),
        }
      );
    }
  );

  server.registerTool(
    "get_pull_requests",
    {
      title: "Get Pull Requests",
      description:
        "Get GitHub pull requests for an entire project or a specific ticket.",
      inputSchema: z.object({
        projectIdentifier: z.string().optional(),
        ticketIdentifier: z.string().optional(),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ projectIdentifier, ticketIdentifier }) => {
      const scopeCheck = checkToolScopes(ctx, ["github:read"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      if (ticketIdentifier?.trim()) {
        const resolved = await resolveAuthorizedTicket(
          ctx,
          ticketIdentifier,
          projectIdentifier
        );
        if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");

        const res = await getTicketGitHubIntegration(
          resolved.ticket.projectId,
          resolved.ticket.id,
          ctx.userId
        );
        if ("error" in res) {
          return mcpToolError(res.error ?? "Access denied.", "FORBIDDEN");
        }

        return mcpToolSuccess(
          `Found ${res.pullRequests.length} pull request(s) for ${resolved.ticket.key}.`,
          {
            ticketKey: resolved.ticket.key,
            pullRequests: res.pullRequests.map((pr) => ({
              number: pr.number,
              title: pr.title,
              state: pr.state,
              reviewState: pr.reviewState,
              sourceBranch: pr.sourceBranch,
              targetBranch: pr.targetBranch,
              url: pr.url,
              mergedAt: pr.mergedAt,
            })),
          }
        );
      }

      if (projectIdentifier?.trim()) {
        const resolved = await resolveAuthorizedProject(ctx, projectIdentifier);
        if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");

        const res = await getProjectGitHubIntegration(
          resolved.project.id,
          ctx.userId
        );
        if ("error" in res) {
          return mcpToolError(res.error ?? "Access denied.", "FORBIDDEN");
        }

        return mcpToolSuccess(
          `Found ${res.repository?.pullRequests.length ?? 0} pull request(s) in ${resolved.project.projectKey}.`,
          {
            projectKey: resolved.project.projectKey,
            pullRequests: (res.repository?.pullRequests ?? []).map((pr) => ({
              number: pr.number,
              title: pr.title,
              state: pr.state,
              reviewState: pr.reviewState,
              sourceBranch: pr.sourceBranch,
              targetBranch: pr.targetBranch,
              url: pr.url,
              mergedAt: pr.mergedAt,
            })),
          }
        );
      }

      return mcpToolError(
        "Please provide either projectIdentifier or ticketIdentifier.",
        "VALIDATION_ERROR"
      );
    }
  );

  server.registerTool(
    "get_ticket_development_activity",
    {
      title: "Get Ticket Development Activity",
      description:
        "Retrieve commits, pull requests, review statuses, and branch permissions linked to a specific ticket.",
      inputSchema: z.object({
        ticketIdentifier: z.string().min(1),
        projectIdentifier: z.string().optional(),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticketIdentifier, projectIdentifier }) => {
      const scopeCheck = checkToolScopes(ctx, ["github:read"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      const resolved = await resolveAuthorizedTicket(
        ctx,
        ticketIdentifier,
        projectIdentifier
      );
      if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");

      const res = await getTicketGitHubIntegration(
        resolved.ticket.projectId,
        resolved.ticket.id,
        ctx.userId
      );
      if ("error" in res) {
        return mcpToolError(res.error ?? "Access denied.", "FORBIDDEN");
      }

      return mcpToolSuccess(
        `Development activity for ${resolved.ticket.key}.`,
        {
          ticketKey: resolved.ticket.key,
          assigneeGitHub: res.assigneeGitHub,
          branches: res.branches.map((tb) => ({
            branchName: tb.branch.name,
            permissionStatus: tb.permissionStatus,
            url: tb.branch.url,
          })),
          commits: res.commits.map((c) => ({
            sha: c.sha,
            message: c.message,
            authorLogin: c.authorLogin,
            url: c.url,
            committedAt: c.committedAt,
          })),
          pullRequests: res.pullRequests.map((pr) => ({
            number: pr.number,
            title: pr.title,
            state: pr.state,
            reviewState: pr.reviewState,
            url: pr.url,
            reviews: pr.reviews.map((r) => ({
              reviewerLogin: r.externalReviewerLogin,
              state: r.state,
              submittedAt: r.submittedAt,
            })),
          })),
        }
      );
    }
  );
}
