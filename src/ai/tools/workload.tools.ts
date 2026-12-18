import { z } from "zod";
import { tool } from "@langchain/core/tools";
import { prisma } from "@/lib/prisma";
import { getProjectMembers } from "@/services/project.service";
import {
  ACTIVE_WORKLOAD_STATUSES,
  classifyWorkloadLevel,
  selectLeastBusyDeveloper,
} from "@/lib/auto-assign";
import type { AgentContext } from "../middleware/auth-context";
import { toolFailure, toolSuccess } from "../utils/errors";
import { resolveUserProject } from "./resolvers";
import type { AgentToolRegistration } from "./types";

async function computeProjectDeveloperWorkloads(
  projectId: string,
  userId: string
) {
  const members = await getProjectMembers(projectId, userId);
  if (!members) return null;

  const devs = members.filter((m) => m.role === "DEVELOPER");
  const devIds = devs.map((d) => d.userId);

  const maxDates =
    devIds.length > 0
      ? await prisma.ticket.groupBy({
          by: ["assigneeId"],
          where: {
            projectId,
            assigneeId: { in: devIds },
            status: { in: [...ACTIVE_WORKLOAD_STATUSES] },
          },
          _max: { updatedAt: true },
        })
      : [];

  const lastMap = new Map(
    maxDates
      .filter((r) => r.assigneeId && r._max.updatedAt)
      .map((r) => [r.assigneeId!, r._max.updatedAt!])
  );

  const candidates = devs.map((d) => ({
    userId: d.userId,
    name: d.user.name,
    email: d.user.email,
    activeTicketCount: d.activeTicketCount,
    workloadLevel: classifyWorkloadLevel(d.activeTicketCount),
    lastAssignedAt: lastMap.get(d.userId) ?? null,
  }));

  const leastBusy = selectLeastBusyDeveloper(candidates);
  const busiest =
    candidates.length > 0
      ? [...candidates].sort((a, b) => b.activeTicketCount - a.activeTicketCount)[0]
      : null;

  return {
    candidates,
    leastBusy,
    busiest,
    idleDevelopers: candidates.filter((c) => c.activeTicketCount === 0),
  };
}

export function buildWorkloadTools(ctx: AgentContext): AgentToolRegistration[] {
  const getDeveloperWorkloadTool = tool(
    async ({ projectIdentifier }) => {
      const resolved = await resolveUserProject(ctx, projectIdentifier);
      if ("error" in resolved) {
        return JSON.stringify(toolFailure(resolved.error, "NOT_FOUND"));
      }
      const stats = await computeProjectDeveloperWorkloads(
        resolved.project.id,
        ctx.userId
      );
      if (!stats) {
        return JSON.stringify(toolFailure("Access denied.", "FORBIDDEN"));
      }

      return JSON.stringify(
        toolSuccess(
          `Loaded active workload for ${stats.candidates.length} eligible developer(s) in ${resolved.project.projectKey}.`,
          {
            project: resolved.project,
            developers: stats.candidates,
            leastBusyDeveloper: stats.leastBusy,
            busiestDeveloper: stats.busiest,
          },
          "workloads"
        )
      );
    },
    {
      name: "get_developer_workload",
      description:
        "Calculate live active workload (BACKLOG, TODO, IN_PROGRESS, IN_REVIEW) per eligible DEVELOPER in a project, and identify least busy & busiest developers.",
      schema: z.object({
        projectIdentifier: z.string().min(1).describe("Project key, name, or ID."),
      }),
    }
  );

  const getProjectWorkloadTool = tool(
    async ({ projectIdentifier }) => {
      const resolved = await resolveUserProject(ctx, projectIdentifier);
      if ("error" in resolved) {
        return JSON.stringify(toolFailure(resolved.error, "NOT_FOUND"));
      }
      const stats = await computeProjectDeveloperWorkloads(
        resolved.project.id,
        ctx.userId
      );
      if (!stats) {
        return JSON.stringify(toolFailure("Access denied.", "FORBIDDEN"));
      }

      return JSON.stringify(
        toolSuccess(
          `Project workload summary for ${resolved.project.projectKey}: ${stats.idleDevelopers.length} idle developer(s) out of ${stats.candidates.length}.`,
          {
            project: resolved.project,
            developers: stats.candidates,
            leastBusyDeveloper: stats.leastBusy,
            busiestDeveloper: stats.busiest,
            idleCount: stats.idleDevelopers.length,
          },
          "workloads"
        )
      );
    },
    {
      name: "get_project_workload",
      description:
        "Retrieve full developer workload summary including idle developers, busiest developer, and recommended developer for auto-assignment.",
      schema: z.object({
        projectIdentifier: z.string().min(1).describe("Project key, name, or ID."),
      }),
    }
  );

  return [
    { tool: getDeveloperWorkloadTool, requiresApproval: false },
    { tool: getProjectWorkloadTool, requiresApproval: false },
  ];
}
