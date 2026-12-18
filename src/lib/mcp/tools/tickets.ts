import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  claimTicket,
  getAvailableTickets,
  getProjectTickets,
  getTicketById,
  releaseTicket,
  updateTicket,
} from "@/services/ticket.service";
import { createComment, getTicketComments } from "@/services/comment.service";
import { getTicketLabels } from "@/services/label.service";
import { syncTicketBranchPermissions } from "@/services/github-provisioning.service";
import type { McpContext } from "../context";
import { mcpToolError, mcpToolSuccess } from "../errors";
import { resolveAuthorizedProject, resolveAuthorizedTicket } from "../resolvers";
import { checkToolScopes, recordMcpMutationAudit } from "../security/authorize";

const STATUS_VALUES = [
  "BACKLOG",
  "TODO",
  "IN_PROGRESS",
  "IN_REVIEW",
  "DONE",
  "CANCELLED",
] as const;

const PRIORITY_VALUES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
const TYPE_VALUES = ["TASK", "BUG", "STORY"] as const;

export function registerTicketTools(server: McpServer, ctx: McpContext) {
  server.registerTool(
    "get_my_tickets",
    {
      title: "Get My Tickets",
      description:
        "Retrieve tickets assigned to the currently authenticated user, with optional filters for project, status, or activeOnly.",
      inputSchema: z.object({
        projectIdentifier: z.string().optional(),
        status: z.enum(STATUS_VALUES).optional(),
        activeOnly: z.boolean().optional(),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ projectIdentifier, status, activeOnly }) => {
      const scopeCheck = checkToolScopes(ctx, ["tickets:read"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      let projectId: string | undefined;
      if (projectIdentifier?.trim()) {
        const resolved = await resolveAuthorizedProject(ctx, projectIdentifier);
        if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");
        projectId = resolved.project.id;
      }

      const tickets = await prisma.ticket.findMany({
        where: {
          assigneeId: ctx.userId,
          project: { members: { some: { userId: ctx.userId } } },
          ...(projectId ? { projectId } : {}),
          ...(status
            ? { status }
            : activeOnly
              ? { status: { in: ["BACKLOG", "TODO", "IN_PROGRESS", "IN_REVIEW"] } }
              : {}),
        },
        include: {
          project: { select: { id: true, name: true, projectKey: true } },
          feature: { select: { id: true, name: true } },
        },
        orderBy: [{ updatedAt: "desc" }],
        take: 40,
      });

      return mcpToolSuccess(
        `Found ${tickets.length} ticket(s) assigned to you.`,
        {
          tickets: tickets.map((t) => ({
            id: t.id,
            key: t.key,
            title: t.title,
            status: t.status,
            priority: t.priority,
            type: t.type,
            projectKey: t.project.projectKey,
            projectName: t.project.name,
            dueDate: t.dueDate?.toISOString() ?? null,
          })),
        }
      );
    }
  );

  server.registerTool(
    "get_project_tickets",
    {
      title: "Get Project Tickets",
      description:
        "List tickets inside an accessible project, optionally filtered by status or priority.",
      inputSchema: z.object({
        projectIdentifier: z.string().min(1),
        status: z.enum(STATUS_VALUES).optional(),
        priority: z.enum(PRIORITY_VALUES).optional(),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ projectIdentifier, status, priority }) => {
      const scopeCheck = checkToolScopes(ctx, ["tickets:read"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      const resolved = await resolveAuthorizedProject(ctx, projectIdentifier);
      if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");

      const res = await getProjectTickets(resolved.project.id, ctx.userId);
      if ("error" in res) {
        return mcpToolError(res.error ?? "Access denied.", "FORBIDDEN");
      }

      let filtered = res.tickets;
      if (status) filtered = filtered.filter((t) => t.status === status);
      if (priority) filtered = filtered.filter((t) => t.priority === priority);

      return mcpToolSuccess(
        `Found ${filtered.length} ticket(s) in ${resolved.project.projectKey}.`,
        {
          projectKey: resolved.project.projectKey,
          tickets: filtered.slice(0, 50).map((t) => ({
            id: t.id,
            key: t.key,
            title: t.title,
            status: t.status,
            priority: t.priority,
            type: t.type,
            assignee: t.assignee,
            dueDate: t.dueDate ? new Date(t.dueDate).toISOString() : null,
          })),
        }
      );
    }
  );

  server.registerTool(
    "get_unassigned_tickets",
    {
      title: "Get Unassigned Tickets",
      description:
        "List unassigned available tickets in a specific project or across all projects you belong to.",
      inputSchema: z.object({
        projectIdentifier: z.string().optional(),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ projectIdentifier }) => {
      const scopeCheck = checkToolScopes(ctx, ["tickets:read"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      if (projectIdentifier?.trim()) {
        const resolved = await resolveAuthorizedProject(ctx, projectIdentifier);
        if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");

        const res = await getAvailableTickets(resolved.project.id, ctx.userId);
        if ("error" in res) {
          return mcpToolError(res.error ?? "Access denied.", "FORBIDDEN");
        }
        return mcpToolSuccess(
          `Found ${res.tickets.length} unassigned ticket(s) in ${resolved.project.projectKey}.`,
          {
            projectKey: resolved.project.projectKey,
            tickets: res.tickets.map((t) => ({
              id: t.id,
              key: t.key,
              title: t.title,
              status: t.status,
              priority: t.priority,
              type: t.type,
            })),
          }
        );
      }

      const unassigned = await prisma.ticket.findMany({
        where: {
          assigneeId: null,
          status: { in: ["BACKLOG", "TODO", "IN_PROGRESS", "IN_REVIEW"] },
          project: { members: { some: { userId: ctx.userId } } },
        },
        include: {
          project: { select: { id: true, name: true, projectKey: true } },
        },
        orderBy: [{ createdAt: "desc" }],
        take: 40,
      });

      return mcpToolSuccess(
        `Found ${unassigned.length} unassigned ticket(s) across your projects.`,
        {
          tickets: unassigned.map((t) => ({
            id: t.id,
            key: t.key,
            title: t.title,
            status: t.status,
            priority: t.priority,
            type: t.type,
            projectKey: t.project.projectKey,
            projectName: t.project.name,
          })),
        }
      );
    }
  );

  server.registerTool(
    "get_ticket_details",
    {
      title: "Get Ticket Details",
      description:
        "Retrieve full details of a ticket (description, status, priority, assignee, labels, and comments) in a project you belong to.",
      inputSchema: z.object({
        ticketIdentifier: z.string().min(1),
        projectIdentifier: z.string().optional(),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ ticketIdentifier, projectIdentifier }) => {
      const scopeCheck = checkToolScopes(ctx, ["tickets:read"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      const resolved = await resolveAuthorizedTicket(
        ctx,
        ticketIdentifier,
        projectIdentifier
      );
      if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");

      const [ticketRes, labelRes, commentRes] = await Promise.all([
        getTicketById(
          resolved.ticket.projectId,
          resolved.ticket.id,
          ctx.userId
        ),
        getTicketLabels(
          resolved.ticket.projectId,
          resolved.ticket.id,
          ctx.userId
        ),
        getTicketComments(
          resolved.ticket.projectId,
          resolved.ticket.id,
          ctx.userId
        ),
      ]);

      if ("error" in ticketRes) {
        return mcpToolError(ticketRes.error ?? "Access denied.", "FORBIDDEN");
      }

      const t = ticketRes.ticket;
      return mcpToolSuccess(`Loaded ticket ${t.key}: ${t.title}.`, {
        ticket: {
          id: t.id,
          key: t.key,
          title: t.title,
          description: t.description,
          status: t.status,
          priority: t.priority,
          type: t.type,
          projectKey: resolved.ticket.project.projectKey,
          projectName: resolved.ticket.project.name,
          assignee: t.assignee,
          createdBy: t.createdBy,
          labels: "labels" in labelRes ? labelRes.labels : [],
          comments: "comments" in commentRes ? commentRes.comments : [],
          dueDate: t.dueDate ? new Date(t.dueDate).toISOString() : null,
          updatedAt: new Date(t.updatedAt).toISOString(),
        },
      });
    }
  );

  server.registerTool(
    "search_tickets",
    {
      title: "Search Tickets",
      description:
        "Search tickets across projects you belong to by text query, status, priority, or ticket type.",
      inputSchema: z.object({
        query: z.string().optional(),
        projectIdentifier: z.string().optional(),
        status: z.enum(STATUS_VALUES).optional(),
        priority: z.enum(PRIORITY_VALUES).optional(),
        type: z.enum(TYPE_VALUES).optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ query, projectIdentifier, status, priority, type, limit }) => {
      const scopeCheck = checkToolScopes(ctx, ["tickets:read"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      let projectId: string | undefined;
      if (projectIdentifier?.trim()) {
        const resolved = await resolveAuthorizedProject(ctx, projectIdentifier);
        if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");
        projectId = resolved.project.id;
      }

      const q = query?.trim();
      const tickets = await prisma.ticket.findMany({
        where: {
          project: { members: { some: { userId: ctx.userId } } },
          ...(projectId ? { projectId } : {}),
          ...(status ? { status } : {}),
          ...(priority ? { priority } : {}),
          ...(type ? { type } : {}),
          ...(q
            ? {
                OR: [
                  { key: { contains: q, mode: "insensitive" } },
                  { title: { contains: q, mode: "insensitive" } },
                  { description: { contains: q, mode: "insensitive" } },
                ],
              }
            : {}),
        },
        include: {
          project: { select: { projectKey: true, name: true } },
          assignee: { select: { id: true, name: true, email: true } },
        },
        orderBy: [{ updatedAt: "desc" }],
        take: limit ?? 25,
      });

      return mcpToolSuccess(`Found ${tickets.length} matching ticket(s).`, {
        tickets: tickets.map((t) => ({
          id: t.id,
          key: t.key,
          title: t.title,
          status: t.status,
          priority: t.priority,
          type: t.type,
          projectKey: t.project.projectKey,
          assignee: t.assignee,
        })),
      });
    }
  );

  server.registerTool(
    "claim_ticket",
    {
      title: "Claim Ticket",
      description:
        "Claim an unassigned ticket in a project where the authenticated user is an eligible member. Automatically uses the currently authenticated application user and provisions branch access when GitHub sync is active. Does not accept a user ID.",
      inputSchema: z.object({
        ticketIdentifier: z.string().min(1),
        projectIdentifier: z.string().optional(),
      }),
      annotations: { readOnlyHint: false },
    },
    async ({ ticketIdentifier, projectIdentifier }) => {
      const scopeCheck = checkToolScopes(ctx, ["tickets:write"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      const resolved = await resolveAuthorizedTicket(
        ctx,
        ticketIdentifier,
        projectIdentifier
      );
      if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");

      const res = await claimTicket(
        resolved.ticket.projectId,
        resolved.ticket.id,
        ctx.userId
      );
      if ("error" in res || !res.ticket) {
        const msg = ("error" in res ? res.error : undefined) ?? "Failed to claim ticket.";
        await recordMcpMutationAudit({
          ctx,
          toolName: "claim_ticket",
          projectId: resolved.ticket.projectId,
          ticketId: resolved.ticket.id,
          targetResourceId: resolved.ticket.key,
          outcome: "DENIED",
          summary: msg,
        });
        return mcpToolError(msg, "status" in res && res.status === 409 ? "CONFLICT" : "FORBIDDEN");
      }

      let githubPermission: unknown = null;
      try {
        githubPermission = await syncTicketBranchPermissions({
          projectId: resolved.ticket.projectId,
          ticketId: resolved.ticket.id,
          previousAssigneeId: null,
          newAssigneeId: ctx.userId,
          actorUserId: ctx.userId,
        });
      } catch {
        githubPermission = { status: "FAILED" };
      }

      await recordMcpMutationAudit({
        ctx,
        toolName: "claim_ticket",
        projectId: resolved.ticket.projectId,
        ticketId: resolved.ticket.id,
        targetResourceId: res.ticket.key,
        outcome: "SUCCESS",
        summary: `Ticket ${res.ticket.key} claimed via MCP (${ctx.clientName}).`,
      });

      return mcpToolSuccess(`Successfully claimed ${res.ticket.key}.`, {
        ticket: res.ticket,
        githubPermission,
      });
    }
  );

  server.registerTool(
    "release_ticket",
    {
      title: "Release Ticket",
      description:
        "Release a claimed ticket back to the available queue (only allowed for the assigned developer or project Team Lead).",
      inputSchema: z.object({
        ticketIdentifier: z.string().min(1),
        projectIdentifier: z.string().optional(),
      }),
      annotations: { readOnlyHint: false },
    },
    async ({ ticketIdentifier, projectIdentifier }) => {
      const scopeCheck = checkToolScopes(ctx, ["tickets:write"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      const resolved = await resolveAuthorizedTicket(
        ctx,
        ticketIdentifier,
        projectIdentifier
      );
      if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");

      const res = await releaseTicket(
        resolved.ticket.projectId,
        resolved.ticket.id,
        ctx.userId
      );
      if ("error" in res || !res.ticket) {
        const msg = ("error" in res ? res.error : undefined) ?? "Failed to release ticket.";
        await recordMcpMutationAudit({
          ctx,
          toolName: "release_ticket",
          projectId: resolved.ticket.projectId,
          ticketId: resolved.ticket.id,
          targetResourceId: resolved.ticket.key,
          outcome: "DENIED",
          summary: msg,
        });
        return mcpToolError(msg, "status" in res && res.status === 409 ? "CONFLICT" : "FORBIDDEN");
      }

      try {
        await syncTicketBranchPermissions({
          projectId: resolved.ticket.projectId,
          ticketId: resolved.ticket.id,
          previousAssigneeId: res.previousAssigneeId ?? null,
          newAssigneeId: null,
          actorUserId: ctx.userId,
        });
      } catch {
        // Non-blocking VCS revocation retry tracked in sync jobs
      }

      await recordMcpMutationAudit({
        ctx,
        toolName: "release_ticket",
        projectId: resolved.ticket.projectId,
        ticketId: resolved.ticket.id,
        targetResourceId: res.ticket.key,
        outcome: "SUCCESS",
        summary: `Ticket ${res.ticket.key} released via MCP.`,
      });

      return mcpToolSuccess(
        `Released ${res.ticket.key} back to unassigned queue.`,
        { ticket: res.ticket }
      );
    }
  );

  server.registerTool(
    "assign_ticket",
    {
      title: "Assign Ticket (Team Lead Only)",
      description:
        "Assign a ticket to an eligible member of the project (only permitted for project Team Leads). Requires explicit confirmation flag confirm=true.",
      inputSchema: z.object({
        ticketIdentifier: z.string().min(1),
        assigneeIdentifier: z
          .string()
          .min(1)
          .describe("Email, name, or member userId of target project member."),
        projectIdentifier: z.string().optional(),
        confirm: z
          .boolean()
          .optional()
          .describe("Set true after confirming assignment with the user."),
      }),
      annotations: { readOnlyHint: false },
    },
    async ({ ticketIdentifier, assigneeIdentifier, projectIdentifier, confirm }) => {
      const scopeCheck = checkToolScopes(ctx, ["assignments:write"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      const resolved = await resolveAuthorizedTicket(
        ctx,
        ticketIdentifier,
        projectIdentifier
      );
      if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");

      const members = await prisma.projectMember.findMany({
        where: { projectId: resolved.ticket.projectId },
        include: { user: { select: { id: true, name: true, email: true } } },
      });

      const cleanTarget = (assigneeIdentifier ?? "").trim().toLowerCase();
      const targetMember = members.find(
        (m) =>
          m.userId.toLowerCase() === cleanTarget ||
          m.user.email?.toLowerCase() === cleanTarget ||
          m.user.name?.toLowerCase() === cleanTarget
      );

      if (!targetMember) {
        return mcpToolError(
          `No project member matched "${assigneeIdentifier}".`,
          "NOT_FOUND"
        );
      }

      if (!confirm) {
        return mcpToolSuccess(
          `Preview: Reassign ${resolved.ticket.key} to ${targetMember.user.name || targetMember.user.email}. Call assign_ticket with confirm=true to apply.`,
          {
            requiresConfirmation: true,
            ticketKey: resolved.ticket.key,
            targetAssignee: targetMember.user,
          }
        );
      }

      const res = await updateTicket(
        resolved.ticket.projectId,
        resolved.ticket.id,
        ctx.userId,
        { assigneeId: targetMember.userId }
      );

      if ("error" in res) {
        await recordMcpMutationAudit({
          ctx,
          toolName: "assign_ticket",
          projectId: resolved.ticket.projectId,
          ticketId: resolved.ticket.id,
          targetResourceId: resolved.ticket.key,
          outcome: "DENIED",
          summary: res.error ?? "Forbidden",
        });
        return mcpToolError(res.error ?? "Permission denied.", "FORBIDDEN");
      }

      if (res.ticket.assigneeId !== res.previousAssigneeId) {
        try {
          await syncTicketBranchPermissions({
            projectId: resolved.ticket.projectId,
            ticketId: resolved.ticket.id,
            previousAssigneeId: res.previousAssigneeId ?? null,
            newAssigneeId: res.ticket.assigneeId ?? null,
            actorUserId: ctx.userId,
          });
        } catch {
          // Tracked in VCS sync jobs
        }
      }

      await recordMcpMutationAudit({
        ctx,
        toolName: "assign_ticket",
        projectId: resolved.ticket.projectId,
        ticketId: resolved.ticket.id,
        targetResourceId: res.ticket.key,
        outcome: "SUCCESS",
        summary: `Assigned ${res.ticket.key} to ${targetMember.user.email || targetMember.userId} via MCP.`,
      });

      return mcpToolSuccess(
        `Assigned ${res.ticket.key} to ${targetMember.user.name || targetMember.user.email}.`,
        { ticket: res.ticket }
      );
    }
  );

  server.registerTool(
    "update_ticket_status",
    {
      title: "Update Ticket Status",
      description:
        "Move an authorized ticket to a new status (BACKLOG, TODO, IN_PROGRESS, IN_REVIEW, DONE, CANCELLED).",
      inputSchema: z.object({
        ticketIdentifier: z.string().min(1),
        status: z.enum(STATUS_VALUES),
        projectIdentifier: z.string().optional(),
      }),
      annotations: { readOnlyHint: false },
    },
    async ({ ticketIdentifier, status, projectIdentifier }) => {
      const scopeCheck = checkToolScopes(ctx, ["tickets:write"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      const resolved = await resolveAuthorizedTicket(
        ctx,
        ticketIdentifier,
        projectIdentifier
      );
      if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");

      const res = await updateTicket(
        resolved.ticket.projectId,
        resolved.ticket.id,
        ctx.userId,
        { status }
      );

      if ("error" in res) {
        await recordMcpMutationAudit({
          ctx,
          toolName: "update_ticket_status",
          projectId: resolved.ticket.projectId,
          ticketId: resolved.ticket.id,
          targetResourceId: resolved.ticket.key,
          outcome: "DENIED",
          summary: res.error ?? "Forbidden",
        });
        return mcpToolError(res.error ?? "Permission denied.", "FORBIDDEN");
      }

      await recordMcpMutationAudit({
        ctx,
        toolName: "update_ticket_status",
        projectId: resolved.ticket.projectId,
        ticketId: resolved.ticket.id,
        targetResourceId: res.ticket.key,
        outcome: "SUCCESS",
        summary: `Status changed to ${status} via MCP.`,
      });

      return mcpToolSuccess(`Updated ${res.ticket.key} status to ${status}.`, {
        ticket: res.ticket,
      });
    }
  );

  server.registerTool(
    "update_ticket_priority",
    {
      title: "Update Ticket Priority",
      description:
        "Change an authorized ticket's priority (LOW, MEDIUM, HIGH, URGENT).",
      inputSchema: z.object({
        ticketIdentifier: z.string().min(1),
        priority: z.enum(PRIORITY_VALUES),
        projectIdentifier: z.string().optional(),
      }),
      annotations: { readOnlyHint: false },
    },
    async ({ ticketIdentifier, priority, projectIdentifier }) => {
      const scopeCheck = checkToolScopes(ctx, ["tickets:write"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      const resolved = await resolveAuthorizedTicket(
        ctx,
        ticketIdentifier,
        projectIdentifier
      );
      if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");

      const res = await updateTicket(
        resolved.ticket.projectId,
        resolved.ticket.id,
        ctx.userId,
        { priority }
      );

      if ("error" in res) {
        return mcpToolError(res.error ?? "Permission denied.", "FORBIDDEN");
      }

      await recordMcpMutationAudit({
        ctx,
        toolName: "update_ticket_priority",
        projectId: resolved.ticket.projectId,
        ticketId: resolved.ticket.id,
        targetResourceId: res.ticket.key,
        outcome: "SUCCESS",
        summary: `Priority changed to ${priority} via MCP.`,
      });

      return mcpToolSuccess(
        `Updated ${res.ticket.key} priority to ${priority}.`,
        { ticket: res.ticket }
      );
    }
  );

  server.registerTool(
    "add_ticket_comment",
    {
      title: "Add Ticket Comment",
      description:
        "Post a comment to a ticket as the currently authenticated user.",
      inputSchema: z.object({
        ticketIdentifier: z.string().min(1),
        content: z.string().trim().min(1).max(2000),
        projectIdentifier: z.string().optional(),
      }),
      annotations: { readOnlyHint: false },
    },
    async ({ ticketIdentifier, content, projectIdentifier }) => {
      const scopeCheck = checkToolScopes(ctx, ["comments:write"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      const resolved = await resolveAuthorizedTicket(
        ctx,
        ticketIdentifier,
        projectIdentifier
      );
      if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");

      const res = await createComment(
        resolved.ticket.projectId,
        resolved.ticket.id,
        ctx.userId,
        content ?? ""
      );

      if ("error" in res) {
        return mcpToolError(res.error ?? "Failed to post comment.", "FORBIDDEN");
      }

      await recordMcpMutationAudit({
        ctx,
        toolName: "add_ticket_comment",
        projectId: resolved.ticket.projectId,
        ticketId: resolved.ticket.id,
        targetResourceId: resolved.ticket.key,
        outcome: "SUCCESS",
        summary: `Posted comment on ${resolved.ticket.key} via MCP.`,
      });

      return mcpToolSuccess(`Comment added to ${resolved.ticket.key}.`, {
        comment: res.comment,
      });
    }
  );
}
