import { prisma } from "@/lib/prisma";
import type { McpContext } from "./context";

export async function resolveAuthorizedProject(
  ctx: McpContext,
  projectIdentifier?: string
) {
  const clean = (projectIdentifier ?? "").trim();
  if (!clean) {
    return {
      error: "Please specify a project key (e.g. BV), project name, or project ID.",
    };
  }

  const memberships = await prisma.projectMember.findMany({
    where: { userId: ctx.userId },
    include: {
      project: {
        select: {
          id: true,
          name: true,
          projectKey: true,
          status: true,
          githubSyncEnabled: true,
        },
      },
    },
  });

  const projects = memberships.map((m) => ({ ...m.project, role: m.role }));
  if (projects.length === 0) {
    return { error: "You do not have access to any projects." };
  }

  const exact = projects.find(
    (p) => p.id === clean || p.projectKey.toLowerCase() === clean.toLowerCase()
  );
  if (exact) return { project: exact };

  const exactName = projects.find(
    (p) => p.name.toLowerCase() === clean.toLowerCase()
  );
  if (exactName) return { project: exactName };

  const partial = projects.filter(
    (p) =>
      p.name.toLowerCase().includes(clean.toLowerCase()) ||
      p.projectKey.toLowerCase().includes(clean.toLowerCase())
  );
  if (partial.length === 1) return { project: partial[0] };
  if (partial.length > 1) {
    return {
      error: `Multiple projects match "${clean}": ${partial.map((p) => p.projectKey).join(", ")}. Please use the exact project key.`,
    };
  }

  return {
    error: "The requested project was not found or is inaccessible.",
  };
}

export async function resolveAuthorizedTicket(
  ctx: McpContext,
  ticketIdentifier?: string,
  projectIdentifier?: string
) {
  const clean = (ticketIdentifier ?? "").trim();
  if (!clean) {
    return { error: "Please specify a ticket key (e.g. BV-12), title, or ID." };
  }

  let scopedProjectId: string | undefined;
  if (projectIdentifier?.trim()) {
    const resolvedProj = await resolveAuthorizedProject(ctx, projectIdentifier);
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
      type: true,
      projectId: true,
      assigneeId: true,
      createdById: true,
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
      type: true,
      projectId: true,
      assigneeId: true,
      createdById: true,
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
      error: `Multiple accessible tickets match "${clean}": ${matches.map((m) => m.key).join(", ")}. Please specify the exact ticket key.`,
    };
  }

  return {
    error: "The requested ticket was not found or is inaccessible.",
  };
}
