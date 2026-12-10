import { z } from "zod";
import { tool } from "@langchain/core/tools";
import { prisma } from "@/lib/prisma";
import {
  getProjectById,
  getProjectFeatures,
  getProjectMembers,
  getProjects,
} from "@/services/project.service";
import type { AgentContext } from "../middleware/auth-context";
import { toolFailure, toolSuccess } from "../utils/errors";
import { resolveUserProject } from "./resolvers";
import type { AgentToolRegistration } from "./types";

export function buildProjectTools(ctx: AgentContext): AgentToolRegistration[] {
  const getMyProjectsTool = tool(
    async ({ roleFilter }) => {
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
            name: p.name,
            projectKey: p.projectKey,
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

      const filtered = roleFilter
        ? enriched.filter((p) => p.myRole === roleFilter)
        : enriched;

      return JSON.stringify(
        toolSuccess(
          `Found ${filtered.length} project(s).`,
          { projects: filtered },
          "projects"
        )
      );
    },
    {
      name: "get_my_projects",
      description:
        "List all projects the authenticated user belongs to, along with their project role (TEAM_LEAD, DEVELOPER, TEACHER), status, member count, and ticket count.",
      schema: z.object({
        roleFilter: z
          .enum(["DEVELOPER", "TEAM_LEAD", "TEACHER"])
          .optional()
          .describe("Optional filter to list only projects where user holds a specific role."),
      }),
    }
  );

  const getProjectDetailsTool = tool(
    async ({ projectIdentifier }) => {
      const resolved = await resolveUserProject(ctx, projectIdentifier);
      if ("error" in resolved) {
        return JSON.stringify(
          toolFailure(resolved.error, "NOT_FOUND", { candidates: resolved.candidates })
        );
      }
      const project = await getProjectById(resolved.project.id, ctx.userId);
      if (!project) {
        return JSON.stringify(toolFailure("Project access denied.", "FORBIDDEN"));
      }
      const members = await getProjectMembers(project.id, ctx.userId);
      const features = await getProjectFeatures(project.id, ctx.userId);

      return JSON.stringify(
        toolSuccess(
          `Loaded project ${project.projectKey} (${project.name}).`,
          {
            project: {
              id: project.id,
              name: project.name,
              projectKey: project.projectKey,
              description: project.description,
              status: project.status,
              githubSyncEnabled: project.githubSyncEnabled,
              ticketCounter: project.ticketCounter,
              memberCount: members?.length ?? 0,
              featureCount: features?.length ?? 0,
            },
          },
          "project_detail"
        )
      );
    },
    {
      name: "get_project_details",
      description:
        "Retrieve full details of a project by its key (e.g. 'BV'), name, or ID.",
      schema: z.object({
        projectIdentifier: z
          .string()
          .min(1)
          .describe("Project key (e.g. BV), project name, or project UUID."),
      }),
    }
  );

  const getProjectFeaturesTool = tool(
    async ({ projectIdentifier }) => {
      const resolved = await resolveUserProject(ctx, projectIdentifier);
      if ("error" in resolved) {
        return JSON.stringify(toolFailure(resolved.error, "NOT_FOUND"));
      }
      const features = await getProjectFeatures(resolved.project.id, ctx.userId);
      if (!features) {
        return JSON.stringify(toolFailure("Not a member of this project.", "FORBIDDEN"));
      }

      const withCounts = await Promise.all(
        features.map(async (f) => ({
          id: f.id,
          name: f.name,
          description: f.description,
          status: f.status,
          ticketCount: await prisma.ticket.count({ where: { featureId: f.id } }),
        }))
      );

      return JSON.stringify(
        toolSuccess(
          `Found ${withCounts.length} feature(s) in ${resolved.project.projectKey}.`,
          {
            project: resolved.project,
            features: withCounts,
          }
        )
      );
    },
    {
      name: "get_project_features",
      description: "List all features/milestones inside an authorized project.",
      schema: z.object({
        projectIdentifier: z.string().min(1).describe("Project key, name, or ID."),
      }),
    }
  );

  const getProjectStatisticsTool = tool(
    async ({ projectIdentifier }) => {
      const resolved = await resolveUserProject(ctx, projectIdentifier);
      if ("error" in resolved) {
        return JSON.stringify(toolFailure(resolved.error, "NOT_FOUND"));
      }

      const tickets = await prisma.ticket.findMany({
        where: { projectId: resolved.project.id },
        select: { status: true, priority: true, assigneeId: true, dueDate: true },
      });

      const now = new Date();
      const byStatus: Record<string, number> = {
        BACKLOG: 0,
        TODO: 0,
        IN_PROGRESS: 0,
        IN_REVIEW: 0,
        DONE: 0,
        CANCELLED: 0,
      };
      let unassigned = 0;
      let overdue = 0;

      for (const t of tickets) {
        byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
        const open = t.status !== "DONE" && t.status !== "CANCELLED";
        if (open && !t.assigneeId) unassigned += 1;
        if (open && t.dueDate && t.dueDate < now) overdue += 1;
      }

      const effectiveTotal = Math.max(0, tickets.length - byStatus.CANCELLED);
      const completionRate =
        effectiveTotal > 0
          ? Math.round((byStatus.DONE / effectiveTotal) * 100)
          : 0;

      return JSON.stringify(
        toolSuccess(
          `Statistics for ${resolved.project.projectKey}: ${byStatus.DONE}/${tickets.length} tickets completed (${completionRate}%).`,
          {
            project: resolved.project,
            totalTickets: tickets.length,
            completionRate,
            unassignedTickets: unassigned,
            overdueTickets: overdue,
            byStatus,
          },
          "project_detail"
        )
      );
    },
    {
      name: "get_project_statistics",
      description:
        "Compute live progress metrics, status breakdown, completion rate, unassigned count, and overdue tickets for a project.",
      schema: z.object({
        projectIdentifier: z.string().min(1).describe("Project key, name, or ID."),
      }),
    }
  );

  const getProjectActivityTool = tool(
    async ({ projectIdentifier, limit }) => {
      const resolved = await resolveUserProject(ctx, projectIdentifier);
      if ("error" in resolved) {
        return JSON.stringify(toolFailure(resolved.error, "NOT_FOUND"));
      }

      const activities = await prisma.activityLog.findMany({
        where: { projectId: resolved.project.id },
        include: {
          user: { select: { id: true, name: true, email: true } },
          ticket: { select: { id: true, key: true, title: true } },
        },
        orderBy: { createdAt: "desc" },
        take: Math.min(Math.max(limit ?? 15, 1), 30),
      });

      return JSON.stringify(
        toolSuccess(
          `Fetched ${activities.length} recent activity log(s) for ${resolved.project.projectKey}.`,
          {
            project: resolved.project,
            activities: activities.map((a) => ({
              id: a.id,
              action: a.action,
              actor: a.user?.name || a.user?.email || "System",
              ticketKey: a.ticket?.key ?? null,
              details: a.details,
              createdAt: a.createdAt.toISOString(),
            })),
          },
          "activities"
        )
      );
    },
    {
      name: "get_project_activity",
      description: "Retrieve recent project activity log entries.",
      schema: z.object({
        projectIdentifier: z.string().min(1).describe("Project key, name, or ID."),
        limit: z.number().int().min(1).max(30).optional(),
      }),
    }
  );

  return [
    { tool: getMyProjectsTool, requiresApproval: false },
    { tool: getProjectDetailsTool, requiresApproval: false },
    { tool: getProjectFeaturesTool, requiresApproval: false },
    { tool: getProjectStatisticsTool, requiresApproval: false },
    { tool: getProjectActivityTool, requiresApproval: false },
  ];
}
