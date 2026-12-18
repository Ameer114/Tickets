import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  getProjectById,
  getProjectMembers,
  getProjects,
} from "@/services/project.service";
import { getProjectTickets } from "@/services/ticket.service";
import type { McpContext } from "../context";
import { mcpToolError, mcpToolSuccess } from "../errors";
import { resolveAuthorizedProject } from "../resolvers";
import {
  checkToolScopes,
  getProjectMembershipForUser,
} from "../security/authorize";

export function registerProjectTools(server: McpServer, ctx: McpContext) {
  server.registerTool(
    "list_my_projects",
    {
      title: "List My Projects",
      description:
        "List all projects the currently authenticated user belongs to, along with their project role and member/ticket counts.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => {
      const scopeCheck = checkToolScopes(ctx, ["projects:read"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      const projects = await getProjects(ctx.userId);
      const memberships = await prisma.projectMember.findMany({
        where: { userId: ctx.userId },
        select: { projectId: true, role: true },
      });
      const roleMap = new Map(memberships.map((m) => [m.projectId, m.role]));

      const enriched = await Promise.all(
        projects.map(async (p) => {
          const [ticketCount, memberCount] = await Promise.all([
            prisma.ticket.count({ where: { projectId: p.id } }),
            prisma.projectMember.count({ where: { projectId: p.id } }),
          ]);
          return {
            id: p.id,
            key: p.projectKey,
            name: p.name,
            description: p.description,
            status: p.status,
            myRole: roleMap.get(p.id) ?? "DEVELOPER",
            githubSyncEnabled: p.githubSyncEnabled,
            ticketCount,
            memberCount,
            createdAt: p.createdAt.toISOString(),
          };
        })
      );

      return mcpToolSuccess(`Found ${enriched.length} accessible project(s).`, {
        projects: enriched,
      });
    }
  );

  server.registerTool(
    "get_project_details",
    {
      title: "Get Project Details",
      description:
        "Get detailed metadata and feature summary for a specific project where the authenticated user is a member.",
      inputSchema: z.object({
        projectIdentifier: z
          .string()
          .min(1)
          .describe("Project key (e.g. BV), project name, or project ID."),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ projectIdentifier }) => {
      const scopeCheck = checkToolScopes(ctx, ["projects:read"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      const resolved = await resolveAuthorizedProject(ctx, projectIdentifier);
      if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");

      const project = await getProjectById(resolved.project.id, ctx.userId);
      if (!project) {
        return mcpToolError(
          "You do not have permission to access this project.",
          "FORBIDDEN"
        );
      }

      const features = await prisma.feature.findMany({
        where: { projectId: project.id },
        select: { id: true, name: true, status: true },
        orderBy: [{ name: "asc" }],
      });

      return mcpToolSuccess(
        `Loaded details for ${project.name} (${project.projectKey}).`,
        {
          project: {
            id: project.id,
            key: project.projectKey,
            name: project.name,
            description: project.description,
            status: project.status,
            myRole: resolved.project.role,
            githubSyncEnabled: project.githubSyncEnabled,
            features,
            createdAt: project.createdAt.toISOString(),
          },
        }
      );
    }
  );

  server.registerTool(
    "get_project_members",
    {
      title: "Get Project Members",
      description:
        "List members of an accessible project along with their project role (DEVELOPER, TEAM_LEAD, TEACHER) and active ticket count.",
      inputSchema: z.object({
        projectIdentifier: z.string().min(1),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ projectIdentifier }) => {
      const scopeCheck = checkToolScopes(ctx, ["members:read"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      const resolved = await resolveAuthorizedProject(ctx, projectIdentifier);
      if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");

      const members = await getProjectMembers(resolved.project.id, ctx.userId);
      if (!members) {
        return mcpToolError(
          "You do not have permission to view members of this project.",
          "FORBIDDEN"
        );
      }

      return mcpToolSuccess(
        `Loaded ${members.length} member(s) for ${resolved.project.projectKey}.`,
        {
          projectKey: resolved.project.projectKey,
          members: members.map((m) => ({
            userId: m.userId,
            name: m.user.name,
            email: m.user.email,
            projectRole: m.role,
            activeTicketCount: m.activeTicketCount,
            workloadLevel: m.workloadLevel,
            joinedAt: m.joinedAt.toISOString(),
          })),
        }
      );
    }
  );

  server.registerTool(
    "get_project_dashboard",
    {
      title: "Get Project Dashboard",
      description:
        "Retrieve live dashboard metrics for a project: total tickets, completion rate, status breakdown, priority breakdown, and team summary.",
      inputSchema: z.object({
        projectIdentifier: z.string().min(1),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ projectIdentifier }) => {
      const scopeCheck = checkToolScopes(ctx, ["projects:read"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      const resolved = await resolveAuthorizedProject(ctx, projectIdentifier);
      if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");

      const ticketRes = await getProjectTickets(resolved.project.id, ctx.userId);
      if ("error" in ticketRes) {
        return mcpToolError(
          ticketRes.error ?? "Access denied.",
          "FORBIDDEN"
        );
      }

      const byStatus: Record<string, number> = {
        BACKLOG: 0,
        TODO: 0,
        IN_PROGRESS: 0,
        IN_REVIEW: 0,
        DONE: 0,
        CANCELLED: 0,
      };
      const byPriority: Record<string, number> = {
        LOW: 0,
        MEDIUM: 0,
        HIGH: 0,
        URGENT: 0,
      };

      let unassignedCount = 0;
      for (const t of ticketRes.tickets) {
        byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
        byPriority[t.priority] = (byPriority[t.priority] ?? 0) + 1;
        if (!t.assigneeId && t.status !== "DONE" && t.status !== "CANCELLED") {
          unassignedCount += 1;
        }
      }

      const total = ticketRes.tickets.length;
      const done = byStatus.DONE ?? 0;

      return mcpToolSuccess(
        `Dashboard summary for ${resolved.project.name} (${resolved.project.projectKey}).`,
        {
          projectKey: resolved.project.projectKey,
          projectName: resolved.project.name,
          totalTickets: total,
          unassignedActiveTickets: unassignedCount,
          completionRatePercent: total > 0 ? Math.round((done / total) * 100) : 0,
          byStatus,
          byPriority,
        }
      );
    }
  );

  server.registerTool(
    "get_project_activity",
    {
      title: "Get Project Activity",
      description:
        "Retrieve recent chronological activity logs for an accessible project.",
      inputSchema: z.object({
        projectIdentifier: z.string().min(1),
        limit: z.number().int().min(1).max(50).optional(),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ projectIdentifier, limit }) => {
      const scopeCheck = checkToolScopes(ctx, ["projects:read"]);
      if (!scopeCheck.allowed) return mcpToolError(scopeCheck.message, "FORBIDDEN");

      const resolved = await resolveAuthorizedProject(ctx, projectIdentifier);
      if ("error" in resolved) return mcpToolError(resolved.error, "NOT_FOUND");

      const member = await getProjectMembershipForUser(
        resolved.project.id,
        ctx.userId
      );
      if (!member) {
        return mcpToolError(
          "You do not have permission to access this project.",
          "FORBIDDEN"
        );
      }

      const activities = await prisma.activityLog.findMany({
        where: { projectId: resolved.project.id },
        include: {
          user: { select: { id: true, name: true, email: true } },
          ticket: { select: { id: true, key: true, title: true } },
        },
        orderBy: [{ createdAt: "desc" }],
        take: limit ?? 25,
      });

      return mcpToolSuccess(
        `Loaded ${activities.length} recent activity entry(ies) for ${resolved.project.projectKey}.`,
        {
          projectKey: resolved.project.projectKey,
          activities: activities.map((a) => ({
            id: a.id,
            action: a.action,
            actor: a.user?.name || a.user?.email || "Member",
            ticketKey: a.ticket?.key ?? null,
            details: a.details,
            createdAt: a.createdAt.toISOString(),
          })),
        }
      );
    }
  );
}
