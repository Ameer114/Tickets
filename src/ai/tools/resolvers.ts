import { prisma } from "@/lib/prisma";
import type { AgentContext } from "../middleware/auth-context";

export type ResolvedProjectResult =
  | {
      project: {
        id: string;
        name: string;
        projectKey: string;
        githubSyncEnabled: boolean;
      };
    }
  | { error: string; candidates?: Array<{ id: string; projectKey: string; name: string }> };

export async function resolveUserProject(
  ctx: AgentContext,
  identifier: string
): Promise<ResolvedProjectResult> {
  const clean = identifier.trim();
  if (!clean) {
    return { error: "Please provide a project key, name, or ID." };
  }

  const memberships = await prisma.projectMember.findMany({
    where: { userId: ctx.userId },
    include: {
      project: {
        select: {
          id: true,
          name: true,
          projectKey: true,
          githubSyncEnabled: true,
        },
      },
    },
  });

  const projects = memberships.map((m) => m.project);
  if (projects.length === 0) {
    return { error: "You do not belong to any projects yet." };
  }

  // 1. Exact ID or exact projectKey match
  const exact = projects.find(
    (p) =>
      p.id === clean || p.projectKey.toLowerCase() === clean.toLowerCase()
  );
  if (exact) return { project: exact };

  // 2. Exact name match
  const exactName = projects.find(
    (p) => p.name.toLowerCase() === clean.toLowerCase()
  );
  if (exactName) return { project: exactName };

  // 3. Partial match
  const partial = projects.filter(
    (p) =>
      p.name.toLowerCase().includes(clean.toLowerCase()) ||
      p.projectKey.toLowerCase().includes(clean.toLowerCase())
  );

  if (partial.length === 1) return { project: partial[0] };
  if (partial.length > 1) {
    return {
      error: `Multiple projects match "${clean}". Please specify the project key.`,
      candidates: partial.map((p) => ({
        id: p.id,
        projectKey: p.projectKey,
        name: p.name,
      })),
    };
  }

  return {
    error: `No accessible project matched "${clean}".`,
  };
}

export type ResolvedTicketResult =
  | {
      ticket: {
        id: string;
        key: string;
        title: string;
        status: string;
        priority: string;
        projectId: string;
        assigneeId: string | null;
        githubBranchEnabled: boolean;
        project: {
          id: string;
          name: string;
          projectKey: string;
          githubSyncEnabled: boolean;
        };
      };
    }
  | {
      error: string;
      candidates?: Array<{
        id: string;
        key: string;
        title: string;
        projectKey: string;
      }>;
    };

export async function resolveUserTicket(
  ctx: AgentContext,
  ticketIdentifier: string,
  projectIdentifier?: string
): Promise<ResolvedTicketResult> {
  const clean = ticketIdentifier.trim();
  if (!clean) {
    return { error: "Please specify a ticket key (e.g. BV-12) or title." };
  }

  let scopedProjectId: string | undefined;
  if (projectIdentifier?.trim()) {
    const resolvedProj = await resolveUserProject(ctx, projectIdentifier);
    if ("error" in resolvedProj) {
      return { error: resolvedProj.error };
    }
    scopedProjectId = resolvedProj.project.id;
  }

  const baseWhere = {
    project: {
      members: {
        some: { userId: ctx.userId },
      },
    },
    ...(scopedProjectId ? { projectId: scopedProjectId } : {}),
  };

  // 1. Exact ID or Key (e.g. "BV-12")
  const exact = await prisma.ticket.findFirst({
    where: {
      ...baseWhere,
      OR: [{ id: clean }, { key: { equals: clean, mode: "insensitive" } }],
    },
    select: {
      id: true,
      key: true,
      title: true,
      status: true,
      priority: true,
      projectId: true,
      assigneeId: true,
      githubBranchEnabled: true,
      project: {
        select: {
          id: true,
          name: true,
          projectKey: true,
          githubSyncEnabled: true,
        },
      },
    },
  });

  if (exact) return { ticket: exact };

  // 2. Title partial search across user's authorized projects
  const matches = await prisma.ticket.findMany({
    where: {
      ...baseWhere,
      title: { contains: clean, mode: "insensitive" },
    },
    select: {
      id: true,
      key: true,
      title: true,
      status: true,
      priority: true,
      projectId: true,
      assigneeId: true,
      githubBranchEnabled: true,
      project: {
        select: {
          id: true,
          name: true,
          projectKey: true,
          githubSyncEnabled: true,
        },
      },
    },
    take: 10,
  });

  if (matches.length === 1) return { ticket: matches[0] };
  if (matches.length > 1) {
    return {
      error: `Multiple tickets matched "${clean}". Please clarify using the exact ticket key.`,
      candidates: matches.map((m) => ({
        id: m.id,
        key: m.key,
        title: m.title,
        projectKey: m.project.projectKey,
      })),
    };
  }

  return { error: `No accessible ticket found matching "${clean}".` };
}
