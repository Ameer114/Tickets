import { z } from "zod";
import { tool } from "@langchain/core/tools";
import { prisma } from "@/lib/prisma";
import {
  autoAssignTicket,
  claimTicket,
  createTicket,
  getAvailableTickets,
  getProjectTickets,
  getTicketById,
  releaseTicket,
  updateTicket,
} from "@/services/ticket.service";
import { getProjectLabels, getTicketLabels } from "@/services/label.service";
import {
  provisionTicketBranch,
  syncTicketBranchPermissions,
} from "@/services/github-provisioning.service";
import type { AgentContext } from "../middleware/auth-context";
import { toolFailure, toolSuccess } from "../utils/errors";
import { resolveUserProject, resolveUserTicket } from "./resolvers";
import type { AgentToolRegistration } from "./types";

const TICKET_STATUS_VALUES = [
  "BACKLOG",
  "TODO",
  "IN_PROGRESS",
  "IN_REVIEW",
  "DONE",
  "CANCELLED",
] as const;

const TICKET_TYPE_VALUES = ["TASK", "BUG", "STORY"] as const;
const TICKET_PRIORITY_VALUES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;

async function resolveProjectMemberByIdentifier(
  projectId: string,
  identifier: string
) {
  const clean = identifier.trim();
  if (!clean) return { error: "Please specify a team member name, email, or ID." };

  const members = await prisma.projectMember.findMany({
    where: { projectId },
    include: {
      user: { select: { id: true, name: true, email: true } },
    },
  });

  const exact = members.find(
    (m) =>
      m.userId === clean ||
      (m.user.email && m.user.email.toLowerCase() === clean.toLowerCase()) ||
      (m.user.name && m.user.name.toLowerCase() === clean.toLowerCase())
  );
  if (exact) return { member: exact };

  const partial = members.filter(
    (m) =>
      (m.user.email &&
        m.user.email.toLowerCase().includes(clean.toLowerCase())) ||
      (m.user.name && m.user.name.toLowerCase().includes(clean.toLowerCase()))
  );
  if (partial.length === 1) return { member: partial[0] };
  if (partial.length > 1) {
    return {
      error: `Multiple members match "${clean}". Please specify their exact email.`,
    };
  }
  return { error: `No project member found matching "${clean}".` };
}

export function buildTicketTools(ctx: AgentContext): AgentToolRegistration[] {
  const getMyTicketsTool = tool(
    async ({ statusFilter, projectIdentifier, activeOnly }) => {
      let projectId: string | undefined;
      if (projectIdentifier?.trim()) {
        const resolved = await resolveUserProject(ctx, projectIdentifier);
        if ("error" in resolved) {
          return JSON.stringify(toolFailure(resolved.error, "NOT_FOUND"));
        }
        projectId = resolved.project.id;
      }

      const where: Record<string, unknown> = {
        assigneeId: ctx.userId,
        project: { members: { some: { userId: ctx.userId } } },
        ...(projectId ? { projectId } : {}),
      };

      if (statusFilter) {
        where.status = statusFilter;
      } else if (activeOnly) {
        where.status = { in: ["BACKLOG", "TODO", "IN_PROGRESS", "IN_REVIEW"] };
      }

      const tickets = await prisma.ticket.findMany({
        where,
        include: {
          project: { select: { id: true, name: true, projectKey: true } },
          assignee: { select: { id: true, name: true, email: true } },
          feature: { select: { id: true, name: true } },
          labels: { include: { label: true } },
        },
        orderBy: [{ updatedAt: "desc" }],
        take: 40,
      });

      return JSON.stringify(
        toolSuccess(
          `Found ${tickets.length} ticket(s) assigned to you.`,
          {
            tickets: tickets.map((t) => ({
              id: t.id,
              key: t.key,
              title: t.title,
              status: t.status,
              priority: t.priority,
              type: t.type,
              dueDate: t.dueDate?.toISOString() ?? null,
              projectId: t.project.id,
              projectKey: t.project.projectKey,
              projectName: t.project.name,
              assignee: t.assignee,
              feature: t.feature,
              labels: t.labels.map((l) => l.label),
            })),
          },
          "tickets"
        )
      );
    },
    {
      name: "get_my_tickets",
      description:
        "Get tickets assigned to the current user, optionally filtered by project, status, or activeOnly.",
      schema: z.object({
        projectIdentifier: z.string().optional(),
        statusFilter: z.enum(TICKET_STATUS_VALUES).optional(),
        activeOnly: z.boolean().optional(),
      }),
    }
  );

  const getAvailableTicketsTool = tool(
    async ({ projectIdentifier }) => {
      if (projectIdentifier?.trim()) {
        const resolved = await resolveUserProject(ctx, projectIdentifier);
        if ("error" in resolved) {
          return JSON.stringify(toolFailure(resolved.error, "NOT_FOUND"));
        }
        const res = await getAvailableTickets(resolved.project.id, ctx.userId);
        if ("error" in res) {
          return JSON.stringify(
            toolFailure(res.error ?? "Access denied.", "FORBIDDEN")
          );
        }
        return JSON.stringify(
          toolSuccess(
            `Found ${res.tickets.length} available unassigned ticket(s) in ${resolved.project.projectKey}.`,
            {
              projectKey: resolved.project.projectKey,
              tickets: res.tickets.map((t) => ({
                id: t.id,
                key: t.key,
                title: t.title,
                status: t.status,
                priority: t.priority,
                type: t.type,
                dueDate: t.dueDate ? new Date(t.dueDate).toISOString() : null,
                projectId: t.projectId,
                projectKey: resolved.project.projectKey,
                projectName: resolved.project.name,
                assignee: null,
                feature: t.feature,
              })),
            },
            "tickets"
          )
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
          feature: { select: { id: true, name: true } },
        },
        orderBy: [{ createdAt: "desc" }],
        take: 40,
      });

      return JSON.stringify(
        toolSuccess(
          `Found ${unassigned.length} available unassigned ticket(s) across your projects.`,
          {
            tickets: unassigned.map((t) => ({
              id: t.id,
              key: t.key,
              title: t.title,
              status: t.status,
              priority: t.priority,
              type: t.type,
              dueDate: t.dueDate?.toISOString() ?? null,
              projectId: t.project.id,
              projectKey: t.project.projectKey,
              projectName: t.project.name,
              assignee: null,
              feature: t.feature,
            })),
          },
          "tickets"
        )
      );
    },
    {
      name: "get_available_tickets",
      description:
        "Find unassigned available tickets that can be claimed or assigned in one project or across all projects you belong to.",
      schema: z.object({
        projectIdentifier: z.string().optional(),
      }),
    }
  );

  const getProjectTicketsTool = tool(
    async ({ projectIdentifier, statusFilter, priorityFilter, completedSinceDays }) => {
      const resolved = await resolveUserProject(ctx, projectIdentifier);
      if ("error" in resolved) {
        return JSON.stringify(toolFailure(resolved.error, "NOT_FOUND"));
      }
      const res = await getProjectTickets(resolved.project.id, ctx.userId);
      if ("error" in res) {
        return JSON.stringify(
          toolFailure(res.error ?? "Access denied.", "FORBIDDEN")
        );
      }

      let filtered = res.tickets;
      if (statusFilter) {
        filtered = filtered.filter((t) => t.status === statusFilter);
      }
      if (priorityFilter) {
        filtered = filtered.filter((t) => t.priority === priorityFilter);
      }
      if (typeof completedSinceDays === "number" && completedSinceDays > 0) {
        const cutoff = Date.now() - completedSinceDays * 24 * 60 * 60 * 1000;
        filtered = filtered.filter(
          (t) =>
            t.status === "DONE" && new Date(t.updatedAt).getTime() >= cutoff
        );
      }

      return JSON.stringify(
        toolSuccess(
          `Found ${filtered.length} ticket(s) in ${resolved.project.name} (${resolved.project.projectKey}).`,
          {
            projectKey: resolved.project.projectKey,
            projectName: resolved.project.name,
            tickets: filtered.slice(0, 40).map((t) => ({
              id: t.id,
              key: t.key,
              title: t.title,
              status: t.status,
              priority: t.priority,
              type: t.type,
              dueDate: t.dueDate ? new Date(t.dueDate).toISOString() : null,
              projectId: t.projectId,
              projectKey: resolved.project.projectKey,
              projectName: resolved.project.name,
              assignee: t.assignee,
              feature: t.feature,
            })),
          },
          "tickets"
        )
      );
    },
    {
      name: "get_project_tickets",
      description:
        "List tickets inside a specific project with optional status, priority, or recent completion window filter.",
      schema: z.object({
        projectIdentifier: z.string().min(1),
        statusFilter: z.enum(TICKET_STATUS_VALUES).optional(),
        priorityFilter: z.enum(TICKET_PRIORITY_VALUES).optional(),
        completedSinceDays: z.number().int().positive().max(365).optional(),
      }),
    }
  );

  const getTicketDetailsTool = tool(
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

      const [res, labelRes, commentCount] = await Promise.all([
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
        prisma.comment.count({ where: { ticketId: resolved.ticket.id } }),
      ]);
      if ("error" in res) {
        return JSON.stringify(
          toolFailure(res.error ?? "Access denied.", "FORBIDDEN")
        );
      }

      const t = res.ticket;
      return JSON.stringify(
        toolSuccess(
          `Loaded details for ${t.key}: ${t.title}.`,
          {
            ticket: {
              id: t.id,
              key: t.key,
              title: t.title,
              description: t.description,
              status: t.status,
              priority: t.priority,
              type: t.type,
              dueDate: t.dueDate ? new Date(t.dueDate).toISOString() : null,
              githubBranchEnabled: t.githubBranchEnabled,
              projectId: t.projectId,
              projectKey: resolved.ticket.project.projectKey,
              projectName: resolved.ticket.project.name,
              assignee: t.assignee,
              createdBy: t.createdBy,
              feature: t.feature,
              labels: "labels" in labelRes ? labelRes.labels : [],
              commentCount,
              createdAt: new Date(t.createdAt).toISOString(),
              updatedAt: new Date(t.updatedAt).toISOString(),
            },
          },
          "ticket_detail"
        )
      );
    },
    {
      name: "get_ticket_details",
      description:
        "Get complete details of a single ticket by key (e.g. BV-12), title, or ID.",
      schema: z.object({
        ticketIdentifier: z.string().min(1),
        projectIdentifier: z.string().optional(),
      }),
    }
  );

  const getTicketLabelsTool = tool(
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

      const [ticketRes, projectLabelsRes] = await Promise.all([
        getTicketLabels(
          resolved.ticket.projectId,
          resolved.ticket.id,
          ctx.userId
        ),
        getProjectLabels(resolved.ticket.projectId, ctx.userId),
      ]);

      if ("error" in ticketRes) {
        return JSON.stringify(
          toolFailure(ticketRes.error ?? "Access denied.", "FORBIDDEN")
        );
      }

      return JSON.stringify(
        toolSuccess(`Loaded labels for ${resolved.ticket.key}.`, {
          ticketKey: resolved.ticket.key,
          labels: ticketRes.labels,
          availableProjectLabels:
            "labels" in projectLabelsRes ? projectLabelsRes.labels : [],
        })
      );
    },
    {
      name: "get_ticket_labels",
      description:
        "List labels attached to a specific ticket and available labels in its project.",
      schema: z.object({
        ticketIdentifier: z.string().min(1),
        projectIdentifier: z.string().optional(),
      }),
    }
  );

  // ---------------- MUTATING TOOLS (HUMAN APPROVAL REQUIRED) ----------------

  const createTicketArgsSchema = z.object({
    projectIdentifier: z.string().min(1).describe("Project key, name, or ID."),
    title: z.string().trim().min(1).max(160),
    description: z.string().max(4000).optional(),
    type: z.enum(TICKET_TYPE_VALUES).optional(),
    priority: z.enum(TICKET_PRIORITY_VALUES).optional(),
    assigneeIdentifier: z
      .string()
      .optional()
      .describe("Optional project member email, name, or user ID."),
    dueDate: z.string().optional().describe("Optional ISO date string."),
    githubBranchEnabled: z.boolean().optional(),
  });

  const createTicketTool = tool(
    async () =>
      JSON.stringify(
        toolFailure("Approval workflow must execute create_ticket.", "CONFLICT")
      ),
    {
      name: "create_ticket",
      description:
        "Create a new ticket in a project (Team Lead only). Requires user confirmation.",
      schema: createTicketArgsSchema,
    }
  );

  const claimTicketArgsSchema = z.object({
    ticketIdentifier: z.string().min(1),
    projectIdentifier: z.string().optional(),
  });

  const claimTicketTool = tool(
    async () =>
      JSON.stringify(
        toolFailure("Approval workflow must execute claim_ticket.", "CONFLICT")
      ),
    {
      name: "claim_ticket",
      description:
        "Claim an unassigned ticket so it is assigned to you and grants GitHub branch access if enabled. Requires user confirmation.",
      schema: claimTicketArgsSchema,
    }
  );

  const releaseTicketArgsSchema = z.object({
    ticketIdentifier: z.string().min(1),
    projectIdentifier: z.string().optional(),
  });

  const releaseTicketTool = tool(
    async () =>
      JSON.stringify(
        toolFailure(
          "Approval workflow must execute release_ticket.",
          "CONFLICT"
        )
      ),
    {
      name: "release_ticket",
      description:
        "Release a claimed ticket back to the available queue (assignee or Team Lead). Requires user confirmation.",
      schema: releaseTicketArgsSchema,
    }
  );

  const updateStatusArgsSchema = z.object({
    ticketIdentifier: z.string().min(1),
    projectIdentifier: z.string().optional(),
    status: z.enum(TICKET_STATUS_VALUES),
  });

  const updateStatusTool = tool(
    async () =>
      JSON.stringify(
        toolFailure(
          "Approval workflow must execute update_ticket_status.",
          "CONFLICT"
        )
      ),
    {
      name: "update_ticket_status",
      description:
        "Change a ticket's status (BACKLOG, TODO, IN_PROGRESS, IN_REVIEW, DONE, CANCELLED). Requires user confirmation.",
      schema: updateStatusArgsSchema,
    }
  );

  const reassignArgsSchema = z.object({
    ticketIdentifier: z.string().min(1),
    projectIdentifier: z.string().optional(),
    assigneeIdentifier: z
      .string()
      .min(1)
      .describe("Email, name, or user ID of the target project member."),
  });

  const reassignTicketTool = tool(
    async () =>
      JSON.stringify(
        toolFailure(
          "Approval workflow must execute reassign_ticket.",
          "CONFLICT"
        )
      ),
    {
      name: "reassign_ticket",
      description:
        "Reassign a ticket to a specific project member (Team Lead only). Requires user confirmation.",
      schema: reassignArgsSchema,
    }
  );

  const autoAssignArgsSchema = z.object({
    ticketIdentifier: z.string().min(1),
    projectIdentifier: z.string().optional(),
  });

  const autoAssignTool = tool(
    async () =>
      JSON.stringify(
        toolFailure(
          "Approval workflow must execute auto_assign_ticket.",
          "CONFLICT"
        )
      ),
    {
      name: "auto_assign_ticket",
      description:
        "Automatically assign an unassigned ticket to the eligible DEVELOPER in the project with the lowest active workload (Team Lead only). Requires user confirmation.",
      schema: autoAssignArgsSchema,
    }
  );

  return [
    { tool: getMyTicketsTool, requiresApproval: false },
    { tool: getAvailableTicketsTool, requiresApproval: false },
    { tool: getProjectTicketsTool, requiresApproval: false },
    { tool: getTicketDetailsTool, requiresApproval: false },
    { tool: getTicketLabelsTool, requiresApproval: false },

    // create_ticket
    {
      tool: createTicketTool,
      requiresApproval: true,
      describeApproval: async (rawArgs) => {
        const parsed = createTicketArgsSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return {
            allowed: false,
            errorMessage: parsed.error.issues.map((i) => i.message).join("; "),
            actionLabel: "Create Ticket",
            targetSummary: "Invalid arguments",
          };
        }
        const resolvedProj = await resolveUserProject(
          ctx,
          parsed.data.projectIdentifier
        );
        if ("error" in resolvedProj) {
          return {
            allowed: false,
            errorMessage: resolvedProj.error,
            actionLabel: "Create Ticket",
            targetSummary: parsed.data.projectIdentifier,
          };
        }
        const membership = await prisma.projectMember.findUnique({
          where: {
            userId_projectId: {
              userId: ctx.userId,
              projectId: resolvedProj.project.id,
            },
          },
        });
        if (!membership || membership.role !== "TEAM_LEAD") {
          return {
            allowed: false,
            errorMessage: `Only Team Leads can create tickets in ${resolvedProj.project.projectKey}.`,
            actionLabel: "Create Ticket",
            targetSummary: resolvedProj.project.name,
          };
        }

        let assigneeId: string | null = null;
        let assigneeLabel = "Unassigned";
        if (parsed.data.assigneeIdentifier?.trim()) {
          const memberRes = await resolveProjectMemberByIdentifier(
            resolvedProj.project.id,
            parsed.data.assigneeIdentifier
          );
          if ("error" in memberRes || !memberRes.member) {
            return {
              allowed: false,
              errorMessage: memberRes.error ?? "Invalid assignee.",
              actionLabel: "Create Ticket",
              targetSummary: resolvedProj.project.name,
            };
          }
          assigneeId = memberRes.member.userId;
          assigneeLabel =
            memberRes.member.user.name ||
            memberRes.member.user.email ||
            memberRes.member.userId;
        }

        return {
          allowed: true,
          actionLabel: `Create Ticket in ${resolvedProj.project.projectKey}`,
          targetSummary: `"${parsed.data.title}" (${parsed.data.type ?? "TASK"}, ${parsed.data.priority ?? "MEDIUM"}, Assignee: ${assigneeLabel})`,
          sanitizedArgs: {
            projectId: resolvedProj.project.id,
            projectKey: resolvedProj.project.projectKey,
            title: parsed.data.title,
            description: parsed.data.description ?? "",
            type: parsed.data.type ?? "TASK",
            priority: parsed.data.priority ?? "MEDIUM",
            assigneeId,
            dueDate: parsed.data.dueDate ?? null,
            githubBranchEnabled:
              parsed.data.githubBranchEnabled ??
              resolvedProj.project.githubSyncEnabled,
          },
        };
      },
      executeAuthorized: async (sanitized) => {
        const {
          projectId,
          projectKey,
          title,
          description,
          type,
          priority,
          assigneeId,
          dueDate,
          githubBranchEnabled,
        } = sanitized as {
          projectId: string;
          projectKey: string;
          title: string;
          description?: string;
          type: "TASK" | "BUG" | "STORY";
          priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
          assigneeId: string | null;
          dueDate: string | null;
          githubBranchEnabled: boolean;
        };

        const res = await createTicket(projectId, ctx.userId, {
          title,
          description,
          type,
          priority,
          assigneeId,
          dueDate,
          githubBranchEnabled,
        });
        if ("error" in res) {
          return toolFailure(
            res.error ?? "Failed to create ticket.",
            "status" in res && res.status === 403
              ? "FORBIDDEN"
              : "VALIDATION_ERROR"
          );
        }

        let githubBranch: unknown = null;
        if (res.ticket.githubBranchEnabled) {
          try {
            githubBranch = await provisionTicketBranch({
              projectId,
              ticketId: res.ticket.id,
              actorUserId: ctx.userId,
            });
            if (res.ticket.assigneeId) {
              await syncTicketBranchPermissions({
                projectId,
                ticketId: res.ticket.id,
                previousAssigneeId: null,
                newAssigneeId: res.ticket.assigneeId,
                actorUserId: ctx.userId,
              });
            }
          } catch {
            githubBranch = {
              status: "FAILED",
              note: "Ticket saved, but GitHub branch provisioning failed.",
            };
          }
        }

        return toolSuccess(
          `Created ticket ${res.ticket.key}: ${res.ticket.title}.`,
          {
            ticket: {
              ...res.ticket,
              projectKey,
            },
            githubBranch,
          },
          "ticket_detail"
        );
      },
    },

    // claim_ticket
    {
      tool: claimTicketTool,
      requiresApproval: true,
      describeApproval: async (rawArgs) => {
        const parsed = claimTicketArgsSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return {
            allowed: false,
            errorMessage: "Invalid claim arguments.",
            actionLabel: "Claim Ticket",
            targetSummary: "Invalid",
          };
        }
        const resolved = await resolveUserTicket(
          ctx,
          parsed.data.ticketIdentifier,
          parsed.data.projectIdentifier
        );
        if ("error" in resolved) {
          return {
            allowed: false,
            errorMessage: resolved.error,
            actionLabel: "Claim Ticket",
            targetSummary: parsed.data.ticketIdentifier,
          };
        }
        if (resolved.ticket.assigneeId) {
          return {
            allowed: false,
            errorMessage: `${resolved.ticket.key} is already assigned.`,
            actionLabel: "Claim Ticket",
            targetSummary: resolved.ticket.key,
          };
        }
        if (
          resolved.ticket.status === "DONE" ||
          resolved.ticket.status === "CANCELLED"
        ) {
          return {
            allowed: false,
            errorMessage: `${resolved.ticket.key} is ${resolved.ticket.status} and cannot be claimed.`,
            actionLabel: "Claim Ticket",
            targetSummary: resolved.ticket.key,
          };
        }
        return {
          allowed: true,
          actionLabel: `Claim ${resolved.ticket.key}`,
          targetSummary: `${resolved.ticket.key} — ${resolved.ticket.title} in ${resolved.ticket.project.name}`,
          sanitizedArgs: {
            projectId: resolved.ticket.projectId,
            ticketId: resolved.ticket.id,
            ticketKey: resolved.ticket.key,
            projectKey: resolved.ticket.project.projectKey,
          },
        };
      },
      executeAuthorized: async (sanitized) => {
        const { projectId, ticketId, projectKey } = sanitized as {
          projectId: string;
          ticketId: string;
          projectKey: string;
        };
        const res = await claimTicket(projectId, ticketId, ctx.userId);
        if ("error" in res || !res.ticket) {
          return toolFailure(
            ("error" in res ? res.error : undefined) ?? "Failed to claim ticket.",
            "status" in res && res.status === 409 ? "CONFLICT" : "FORBIDDEN"
          );
        }

        let githubPermission: unknown = null;
        try {
          githubPermission = await syncTicketBranchPermissions({
            projectId,
            ticketId,
            previousAssigneeId: null,
            newAssigneeId: ctx.userId,
            actorUserId: ctx.userId,
          });
        } catch {
          githubPermission = {
            status: "FAILED",
            note: "Ticket claimed, but GitHub branch permission sync failed.",
          };
        }

        return toolSuccess(
          `Successfully claimed ${res.ticket.key}.`,
          {
            ticket: { ...res.ticket, projectKey },
            githubPermission,
          },
          "ticket_detail"
        );
      },
    },

    // release_ticket
    {
      tool: releaseTicketTool,
      requiresApproval: true,
      describeApproval: async (rawArgs) => {
        const parsed = releaseTicketArgsSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return {
            allowed: false,
            errorMessage: "Invalid release arguments.",
            actionLabel: "Release Ticket",
            targetSummary: "Invalid",
          };
        }
        const resolved = await resolveUserTicket(
          ctx,
          parsed.data.ticketIdentifier,
          parsed.data.projectIdentifier
        );
        if ("error" in resolved) {
          return {
            allowed: false,
            errorMessage: resolved.error,
            actionLabel: "Release Ticket",
            targetSummary: parsed.data.ticketIdentifier,
          };
        }
        if (!resolved.ticket.assigneeId) {
          return {
            allowed: false,
            errorMessage: `${resolved.ticket.key} is already unassigned.`,
            actionLabel: "Release Ticket",
            targetSummary: resolved.ticket.key,
          };
        }
        const membership = await prisma.projectMember.findUnique({
          where: {
            userId_projectId: {
              userId: ctx.userId,
              projectId: resolved.ticket.projectId,
            },
          },
        });
        if (
          resolved.ticket.assigneeId !== ctx.userId &&
          membership?.role !== "TEAM_LEAD"
        ) {
          return {
            allowed: false,
            errorMessage:
              "Only the assigned developer or a Team Lead can release this ticket.",
            actionLabel: "Release Ticket",
            targetSummary: resolved.ticket.key,
          };
        }

        return {
          allowed: true,
          actionLabel: `Release ${resolved.ticket.key}`,
          targetSummary: `${resolved.ticket.key} — ${resolved.ticket.title} (returns to available tasks)`,
          sanitizedArgs: {
            projectId: resolved.ticket.projectId,
            ticketId: resolved.ticket.id,
            ticketKey: resolved.ticket.key,
            projectKey: resolved.ticket.project.projectKey,
          },
        };
      },
      executeAuthorized: async (sanitized) => {
        const { projectId, ticketId, projectKey } = sanitized as {
          projectId: string;
          ticketId: string;
          projectKey: string;
        };
        const res = await releaseTicket(projectId, ticketId, ctx.userId);
        if ("error" in res || !res.ticket) {
          return toolFailure(
            ("error" in res ? res.error : undefined) ?? "Failed to release ticket.",
            "status" in res && res.status === 409 ? "CONFLICT" : "FORBIDDEN"
          );
        }

        let githubPermission: unknown = null;
        try {
          githubPermission = await syncTicketBranchPermissions({
            projectId,
            ticketId,
            previousAssigneeId: res.previousAssigneeId ?? null,
            newAssigneeId: null,
            actorUserId: ctx.userId,
          });
        } catch {
          githubPermission = { status: "FAILED" };
        }

        return toolSuccess(
          `Released ${res.ticket.key} back to available tasks.`,
          {
            ticket: { ...res.ticket, projectKey },
            githubPermission,
          },
          "ticket_detail"
        );
      },
    },

    // update_ticket_status
    {
      tool: updateStatusTool,
      requiresApproval: true,
      describeApproval: async (rawArgs) => {
        const parsed = updateStatusArgsSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return {
            allowed: false,
            errorMessage: "Invalid status arguments.",
            actionLabel: "Update Status",
            targetSummary: "Invalid",
          };
        }
        const resolved = await resolveUserTicket(
          ctx,
          parsed.data.ticketIdentifier,
          parsed.data.projectIdentifier
        );
        if ("error" in resolved) {
          return {
            allowed: false,
            errorMessage: resolved.error,
            actionLabel: "Update Status",
            targetSummary: parsed.data.ticketIdentifier,
          };
        }
        const membership = await prisma.projectMember.findUnique({
          where: {
            userId_projectId: {
              userId: ctx.userId,
              projectId: resolved.ticket.projectId,
            },
          },
        });
        const full = await prisma.ticket.findUnique({
          where: { id: resolved.ticket.id },
          select: { createdById: true, assigneeId: true },
        });
        const allowed =
          membership?.role === "TEAM_LEAD" ||
          membership?.role === "TEACHER" ||
          full?.createdById === ctx.userId ||
          full?.assigneeId === ctx.userId;

        if (!allowed) {
          return {
            allowed: false,
            errorMessage: `You do not have permission to update ${resolved.ticket.key}.`,
            actionLabel: "Update Status",
            targetSummary: resolved.ticket.key,
          };
        }

        return {
          allowed: true,
          actionLabel: `Move ${resolved.ticket.key} to ${parsed.data.status}`,
          targetSummary: `${resolved.ticket.key}: ${resolved.ticket.status} -> ${parsed.data.status}`,
          sanitizedArgs: {
            projectId: resolved.ticket.projectId,
            ticketId: resolved.ticket.id,
            ticketKey: resolved.ticket.key,
            projectKey: resolved.ticket.project.projectKey,
            status: parsed.data.status,
          },
        };
      },
      executeAuthorized: async (sanitized) => {
        const { projectId, ticketId, projectKey, status } = sanitized as {
          projectId: string;
          ticketId: string;
          projectKey: string;
          status: (typeof TICKET_STATUS_VALUES)[number];
        };
        const res = await updateTicket(projectId, ticketId, ctx.userId, {
          status,
        });
        if ("error" in res) {
          return toolFailure(
            res.error ?? "Failed to update ticket status.",
            "FORBIDDEN"
          );
        }
        return toolSuccess(
          `Updated ${res.ticket.key} status to ${res.ticket.status}.`,
          {
            ticket: { ...res.ticket, projectKey },
          },
          "ticket_detail"
        );
      },
    },

    // reassign_ticket
    {
      tool: reassignTicketTool,
      requiresApproval: true,
      describeApproval: async (rawArgs) => {
        const parsed = reassignArgsSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return {
            allowed: false,
            errorMessage: "Invalid reassignment arguments.",
            actionLabel: "Reassign Ticket",
            targetSummary: "Invalid",
          };
        }
        const resolved = await resolveUserTicket(
          ctx,
          parsed.data.ticketIdentifier,
          parsed.data.projectIdentifier
        );
        if ("error" in resolved) {
          return {
            allowed: false,
            errorMessage: resolved.error,
            actionLabel: "Reassign Ticket",
            targetSummary: parsed.data.ticketIdentifier,
          };
        }
        const membership = await prisma.projectMember.findUnique({
          where: {
            userId_projectId: {
              userId: ctx.userId,
              projectId: resolved.ticket.projectId,
            },
          },
        });
        if (membership?.role !== "TEAM_LEAD") {
          return {
            allowed: false,
            errorMessage: "Only the Team Lead can reassign tickets.",
            actionLabel: "Reassign Ticket",
            targetSummary: resolved.ticket.key,
          };
        }

        const memberRes = await resolveProjectMemberByIdentifier(
          resolved.ticket.projectId,
          parsed.data.assigneeIdentifier
        );
        if ("error" in memberRes || !memberRes.member) {
          return {
            allowed: false,
            errorMessage: memberRes.error ?? "Assignee not found.",
            actionLabel: "Reassign Ticket",
            targetSummary: resolved.ticket.key,
          };
        }

        const label =
          memberRes.member.user.name || memberRes.member.user.email;
        return {
          allowed: true,
          actionLabel: `Reassign ${resolved.ticket.key} to ${label}`,
          targetSummary: `${resolved.ticket.key} (${resolved.ticket.title}) -> ${label}`,
          sanitizedArgs: {
            projectId: resolved.ticket.projectId,
            ticketId: resolved.ticket.id,
            ticketKey: resolved.ticket.key,
            projectKey: resolved.ticket.project.projectKey,
            assigneeId: memberRes.member.userId,
            assigneeLabel: label,
          },
        };
      },
      executeAuthorized: async (sanitized) => {
        const { projectId, ticketId, projectKey, assigneeId, assigneeLabel } =
          sanitized as {
            projectId: string;
            ticketId: string;
            projectKey: string;
            assigneeId: string;
            assigneeLabel: string;
          };
        const res = await updateTicket(projectId, ticketId, ctx.userId, {
          assigneeId,
        });
        if ("error" in res) {
          return toolFailure(
            res.error ?? "Failed to reassign ticket.",
            "FORBIDDEN"
          );
        }

        let githubPermission: unknown = null;
        if (res.ticket.assigneeId !== res.previousAssigneeId) {
          try {
            githubPermission = await syncTicketBranchPermissions({
              projectId,
              ticketId,
              previousAssigneeId: res.previousAssigneeId ?? null,
              newAssigneeId: res.ticket.assigneeId ?? null,
              actorUserId: ctx.userId,
            });
          } catch {
            githubPermission = { status: "FAILED" };
          }
        }

        return toolSuccess(
          `Assigned ${res.ticket.key} to ${assigneeLabel}.`,
          {
            ticket: { ...res.ticket, projectKey },
            githubPermission,
          },
          "ticket_detail"
        );
      },
    },

    // auto_assign_ticket
    {
      tool: autoAssignTool,
      requiresApproval: true,
      describeApproval: async (rawArgs) => {
        const parsed = autoAssignArgsSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return {
            allowed: false,
            errorMessage: "Invalid auto-assign arguments.",
            actionLabel: "Auto-Assign Ticket",
            targetSummary: "Invalid",
          };
        }
        const resolved = await resolveUserTicket(
          ctx,
          parsed.data.ticketIdentifier,
          parsed.data.projectIdentifier
        );
        if ("error" in resolved) {
          return {
            allowed: false,
            errorMessage: resolved.error,
            actionLabel: "Auto-Assign Ticket",
            targetSummary: parsed.data.ticketIdentifier,
          };
        }
        const membership = await prisma.projectMember.findUnique({
          where: {
            userId_projectId: {
              userId: ctx.userId,
              projectId: resolved.ticket.projectId,
            },
          },
        });
        if (membership?.role !== "TEAM_LEAD") {
          return {
            allowed: false,
            errorMessage: "Only Team Leads can auto-assign tickets.",
            actionLabel: "Auto-Assign Ticket",
            targetSummary: resolved.ticket.key,
          };
        }
        if (resolved.ticket.assigneeId) {
          return {
            allowed: false,
            errorMessage: `${resolved.ticket.key} is already assigned.`,
            actionLabel: "Auto-Assign Ticket",
            targetSummary: resolved.ticket.key,
          };
        }
        if (
          resolved.ticket.status === "DONE" ||
          resolved.ticket.status === "CANCELLED"
        ) {
          return {
            allowed: false,
            errorMessage: `Completed or cancelled tickets cannot be auto-assigned.`,
            actionLabel: "Auto-Assign Ticket",
            targetSummary: resolved.ticket.key,
          };
        }

        return {
          allowed: true,
          actionLabel: `Auto-Assign ${resolved.ticket.key}`,
          targetSummary: `${resolved.ticket.key} (${resolved.ticket.title}) to lowest-workload DEVELOPER in ${resolved.ticket.project.projectKey}`,
          sanitizedArgs: {
            projectId: resolved.ticket.projectId,
            ticketId: resolved.ticket.id,
            ticketKey: resolved.ticket.key,
            projectKey: resolved.ticket.project.projectKey,
          },
        };
      },
      executeAuthorized: async (sanitized) => {
        const { projectId, ticketId, projectKey } = sanitized as {
          projectId: string;
          ticketId: string;
          projectKey: string;
        };
        const res = await autoAssignTicket(projectId, ticketId, ctx.userId);
        if ("error" in res) {
          return toolFailure(
            res.error ?? "Auto-assign failed.",
            res.status === 409 ? "CONFLICT" : "FORBIDDEN"
          );
        }

        let githubPermission: unknown = null;
        try {
          githubPermission = await syncTicketBranchPermissions({
            projectId,
            ticketId,
            previousAssigneeId: null,
            newAssigneeId: res.selectedDeveloper.userId,
            actorUserId: ctx.userId,
          });
        } catch {
          githubPermission = { status: "FAILED" };
        }

        return toolSuccess(
          `Auto-assigned ${res.ticket.key} to ${res.selectedDeveloper.name || res.selectedDeveloper.email} (active workload: ${res.selectedDeveloper.activeTicketCount}).`,
          {
            ticket: { ...res.ticket, projectKey },
            selectedDeveloper: res.selectedDeveloper,
            workloads: res.workloads,
            githubPermission,
          },
          "ticket_detail"
        );
      },
    },
  ];
}
