import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { canEditTicket } from "@/lib/permissions";
import { getProjectTickets } from "@/services/ticket.service";
import type { McpContext } from "../context";
import { mcpToolError, mcpToolSuccess } from "../errors";
import { resolveAuthorizedProject, resolveAuthorizedTicket } from "../resolvers";
import {
  checkToolScopes,
  getProjectMembershipForUser,
} from "../security/authorize";

const ALL_WORKFLOW_STATUSES = [
  "BACKLOG",
  "TODO",
  "IN_PROGRESS",
  "IN_REVIEW",
  "DONE",
  "CANCELLED",
] as const;

export function registerAgileTools(server: McpServer, ctx: McpContext) {
  server.registerTool(
    "get_project_backlog",
    {
      title: "Get Project Backlog",
      description:
        "Retrieve all BACKLOG tickets for an accessible project sorted by priority and update time.",
      inputSchema: z.object({
        projectIdentifier: z.string().min(1),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ projectIdentifier }) => {
      const scopeCheck = checkToolScopes(ctx, ["sprints:read", "tickets:read"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      const resolved = await resolveAuthorizedProject(ctx, projectIdentifier);
      if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");

      const res = await getProjectTickets(resolved.project.id, ctx.userId);
      if ("error" in res) {
        return mcpToolError(res.error ?? "Access denied.", "FORBIDDEN");
      }

      const backlog = res.tickets.filter((t) => t.status === "BACKLOG");
      return mcpToolSuccess(
        `Found ${backlog.length} backlog ticket(s) in ${resolved.project.projectKey}.`,
        {
          projectKey: resolved.project.projectKey,
          backlog: backlog.map((t) => ({
            id: t.id,
            key: t.key,
            title: t.title,
            priority: t.priority,
            type: t.type,
            assignee: t.assignee,
          })),
        }
      );
    }
  );

  server.registerTool(
    "get_kanban_board",
    {
      title: "Get Kanban Board",
      description:
        "Retrieve the Kanban board columns (BACKLOG, TODO, IN_PROGRESS, IN_REVIEW, DONE, CANCELLED) and tickets for an accessible project.",
      inputSchema: z.object({
        projectIdentifier: z.string().min(1),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ projectIdentifier }) => {
      const scopeCheck = checkToolScopes(ctx, ["sprints:read", "tickets:read"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      const resolved = await resolveAuthorizedProject(ctx, projectIdentifier);
      if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");

      const res = await getProjectTickets(resolved.project.id, ctx.userId);
      if ("error" in res) {
        return mcpToolError(res.error ?? "Access denied.", "FORBIDDEN");
      }

      const columns = ALL_WORKFLOW_STATUSES.map((status) => {
        const columnTickets = res.tickets.filter((t) => t.status === status);
        return {
          status,
          count: columnTickets.length,
          tickets: columnTickets.slice(0, 25).map((t) => ({
            id: t.id,
            key: t.key,
            title: t.title,
            priority: t.priority,
            type: t.type,
            assignee: t.assignee,
          })),
        };
      });

      return mcpToolSuccess(
        `Loaded Kanban board for ${resolved.project.projectKey}.`,
        {
          projectKey: resolved.project.projectKey,
          columns,
        }
      );
    }
  );

  server.registerTool(
    "get_workflow_statuses",
    {
      title: "Get Workflow Statuses",
      description:
        "List all valid ticket workflow statuses supported by the platform.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => {
      const scopeCheck = checkToolScopes(ctx, ["sprints:read"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      return mcpToolSuccess("Supported Kanban workflow statuses.", {
        statuses: ALL_WORKFLOW_STATUSES,
        activeWorkloadStatuses: [
          "BACKLOG",
          "TODO",
          "IN_PROGRESS",
          "IN_REVIEW",
        ],
      });
    }
  );

  server.registerTool(
    "get_allowed_transitions",
    {
      title: "Get Allowed Transitions",
      description:
        "Inspect which workflow status transitions the authenticated user is permitted to make on a specific ticket.",
      inputSchema: z.object({
        ticketIdentifier: z.string().min(1),
        projectIdentifier: z.string().optional(),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticketIdentifier, projectIdentifier }) => {
      const scopeCheck = checkToolScopes(ctx, ["sprints:read", "tickets:read"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      const resolved = await resolveAuthorizedTicket(
        ctx,
        ticketIdentifier,
        projectIdentifier
      );
      if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");

      const member = await getProjectMembershipForUser(
        resolved.ticket.projectId,
        ctx.userId
      );
      const canTransition = canEditTicket(
        member?.role ?? null,
        ctx.userId,
        resolved.ticket
      );

      const allowedTargets = canTransition
        ? ALL_WORKFLOW_STATUSES.filter((s) => s !== resolved.ticket.status)
        : [];

      return mcpToolSuccess(
        canTransition
          ? `User can transition ${resolved.ticket.key} from ${resolved.ticket.status}.`
          : `User does not currently have edit permission to transition ${resolved.ticket.key}.`,
        {
          ticketKey: resolved.ticket.key,
          currentStatus: resolved.ticket.status,
          canTransition,
          allowedTargets,
        }
      );
    }
  );
}
