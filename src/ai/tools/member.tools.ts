import { z } from "zod";
import { tool } from "@langchain/core/tools";
import { prisma } from "@/lib/prisma";
import { getProjectMembers } from "@/services/project.service";
import type { AgentContext } from "../middleware/auth-context";
import { toolFailure, toolSuccess } from "../utils/errors";
import { resolveUserProject } from "./resolvers";
import type { AgentToolRegistration } from "./types";

export function buildMemberTools(ctx: AgentContext): AgentToolRegistration[] {
  const getProjectMembersTool = tool(
    async ({ projectIdentifier }) => {
      const resolved = await resolveUserProject(ctx, projectIdentifier);
      if ("error" in resolved) {
        return JSON.stringify(toolFailure(resolved.error, "NOT_FOUND"));
      }
      const members = await getProjectMembers(resolved.project.id, ctx.userId);
      if (!members) {
        return JSON.stringify(toolFailure("Access denied.", "FORBIDDEN"));
      }

      return JSON.stringify(
        toolSuccess(
          `${members.length} member(s) in ${resolved.project.projectKey}.`,
          { project: resolved.project, members },
          "members"
        )
      );
    },
    {
      name: "get_project_members",
      description:
        "List all members in an authorized project with their project role, active ticket count, and workload level.",
      schema: z.object({
        projectIdentifier: z.string().min(1).describe("Project key, name, or ID."),
      }),
    }
  );

  const getMyTeamTool = tool(
    async ({ projectIdentifier }) => {
      const resolved = await resolveUserProject(ctx, projectIdentifier);
      if ("error" in resolved) {
        return JSON.stringify(toolFailure(resolved.error, "NOT_FOUND"));
      }
      const members = await getProjectMembers(resolved.project.id, ctx.userId);
      if (!members) {
        return JSON.stringify(toolFailure("Access denied.", "FORBIDDEN"));
      }
      const developers = members.filter((m) => m.role === "DEVELOPER");
      const teamLeads = members.filter((m) => m.role === "TEAM_LEAD");
      const teachers = members.filter((m) => m.role === "TEACHER");

      return JSON.stringify(
        toolSuccess(
          `Team summary for ${resolved.project.projectKey}: ${teamLeads.length} Team Lead(s), ${developers.length} Developer(s), ${teachers.length} Teacher(s).`,
          {
            project: resolved.project,
            members,
            counts: {
              developers: developers.length,
              teamLeads: teamLeads.length,
              teachers: teachers.length,
            },
          },
          "members"
        )
      );
    },
    {
      name: "get_my_team",
      description:
        "Get team composition broken down by Team Lead, Developers, and Teachers for a project.",
      schema: z.object({
        projectIdentifier: z.string().min(1).describe("Project key, name, or ID."),
      }),
    }
  );

  const getTeamLeadTool = tool(
    async ({ projectIdentifier }) => {
      const resolved = await resolveUserProject(ctx, projectIdentifier);
      if ("error" in resolved) {
        return JSON.stringify(toolFailure(resolved.error, "NOT_FOUND"));
      }
      const members = await getProjectMembers(resolved.project.id, ctx.userId);
      if (!members) {
        return JSON.stringify(toolFailure("Access denied.", "FORBIDDEN"));
      }
      const leads = members.filter((m) => m.role === "TEAM_LEAD");
      return JSON.stringify(
        toolSuccess(
          `Team Lead(s) for ${resolved.project.projectKey}: ${leads.map((l) => l.user.name || l.user.email).join(", ")}`,
          { project: resolved.project, members: leads },
          "members"
        )
      );
    },
    {
      name: "get_team_lead",
      description: "Find who holds the TEAM_LEAD role for a project.",
      schema: z.object({
        projectIdentifier: z.string().min(1).describe("Project key, name, or ID."),
      }),
    }
  );

  const getMemberDetailsTool = tool(
    async ({ projectIdentifier, memberQuery }) => {
      const resolved = await resolveUserProject(ctx, projectIdentifier);
      if ("error" in resolved) {
        return JSON.stringify(toolFailure(resolved.error, "NOT_FOUND"));
      }
      const members = await getProjectMembers(resolved.project.id, ctx.userId);
      if (!members) {
        return JSON.stringify(toolFailure("Access denied.", "FORBIDDEN"));
      }
      const q = memberQuery.trim().toLowerCase();
      const match = members.find(
        (m) =>
          m.userId === memberQuery ||
          (m.user.email ?? "").toLowerCase() === q ||
          (m.user.name ?? "").toLowerCase().includes(q)
      );

      if (!match) {
        return JSON.stringify(
          toolFailure(`No project member matched "${memberQuery}".`, "NOT_FOUND")
        );
      }

      const activeTickets = await prisma.ticket.findMany({
        where: {
          projectId: resolved.project.id,
          assigneeId: match.userId,
          status: { in: ["BACKLOG", "TODO", "IN_PROGRESS", "IN_REVIEW"] },
        },
        select: {
          id: true,
          key: true,
          title: true,
          status: true,
          priority: true,
          dueDate: true,
        },
        orderBy: { updatedAt: "desc" },
      });

      return JSON.stringify(
        toolSuccess(
          `${match.user.name || match.user.email} (${match.role}) has ${activeTickets.length} active ticket(s) in ${resolved.project.projectKey}.`,
          {
            project: resolved.project,
            member: match,
            tickets: activeTickets,
          },
          "tickets"
        )
      );
    },
    {
      name: "get_member_details",
      description:
        "Inspect a specific project member's role, workload, and active tickets.",
      schema: z.object({
        projectIdentifier: z.string().min(1),
        memberQuery: z.string().min(1).describe("Member name, email, or userId."),
      }),
    }
  );

  const getMemberActiveTicketsTool = tool(
    async ({ projectIdentifier, memberQuery }) => {
      const resolved = await resolveUserProject(ctx, projectIdentifier);
      if ("error" in resolved) {
        return JSON.stringify(toolFailure(resolved.error, "NOT_FOUND"));
      }
      const members = await getProjectMembers(resolved.project.id, ctx.userId);
      if (!members) {
        return JSON.stringify(toolFailure("Access denied.", "FORBIDDEN"));
      }
      const q = memberQuery.trim().toLowerCase();
      const match = members.find(
        (m) =>
          m.userId === memberQuery ||
          (m.user.email ?? "").toLowerCase() === q ||
          (m.user.name ?? "").toLowerCase().includes(q)
      );
      if (!match) {
        return JSON.stringify(
          toolFailure(`No project member matched "${memberQuery}".`, "NOT_FOUND")
        );
      }

      const tickets = await prisma.ticket.findMany({
        where: {
          projectId: resolved.project.id,
          assigneeId: match.userId,
          status: { in: ["BACKLOG", "TODO", "IN_PROGRESS", "IN_REVIEW"] },
        },
        include: {
          assignee: { select: { id: true, name: true, email: true } },
          project: { select: { id: true, name: true, projectKey: true } },
        },
        orderBy: { updatedAt: "desc" },
      });

      return JSON.stringify(
        toolSuccess(
          `${match.user.name || match.user.email} has ${tickets.length} active ticket(s) in ${resolved.project.projectKey}.`,
          { tickets },
          "tickets"
        )
      );
    },
    {
      name: "get_member_active_tickets",
      description:
        "Get active assigned tickets for a specific member inside a project.",
      schema: z.object({
        projectIdentifier: z.string().min(1),
        memberQuery: z.string().min(1).describe("Member name, email, or userId."),
      }),
    }
  );

  return [
    { tool: getProjectMembersTool, requiresApproval: false },
    { tool: getMyTeamTool, requiresApproval: false },
    { tool: getTeamLeadTool, requiresApproval: false },
    { tool: getMemberDetailsTool, requiresApproval: false },
    { tool: getMemberActiveTicketsTool, requiresApproval: false },
  ];
}
