
import { prisma } from "@/lib/prisma";
import {
  ACTIVE_WORKLOAD_STATUSES,
  classifyWorkloadLevel,
} from "@/lib/auto-assign";

type CreateProjectInput = {
    name: string;
    description?: string;
    projectKey: string;
    createdById: string;
    githubSyncEnabled?: boolean;
};

// Create a project

export async function createProject(data: CreateProjectInput) {
  const project = await prisma.project.create({
    data: {
      name: data.name.trim(),
      description: data.description?.trim() || null,
      projectKey: data.projectKey.trim().toUpperCase(),
      createdById: data.createdById,
      githubSyncEnabled: Boolean(data.githubSyncEnabled),

      members: {
        create: {
          user: {
            connect: {
                id: data.createdById,
        },
    },
          role: "TEAM_LEAD",
        },
      },
    },
    include: {
      members: true,
    },
  });

  return project;
}


export async function getProjects(userId: string) {
  const projects = await prisma.project.findMany({
    where: {
      members: {
        some: {
          userId: userId,
        },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
  });

  return projects;
}


// Fetch all projects
export async function getAllProjects() {
    return await prisma.project.findMany({
        orderBy: {
            createdAt: "desc",
        },
    });
}



export async function getProjectById(
  projectId: string,
  userId: string
) {
  const project = await prisma.project.findFirst({
    where: {
      id: projectId,

      members: {
        some: {
          userId: userId,
        },
      },
    },
  });

  return project;
}



type UpdateProjectInput = {
  name?: string;
  description?: string | null;
};

export async function updateProject(
  projectId: string,
  userId: string,
  data: UpdateProjectInput
) {
  // Check whether the user is TEAM_LEAD of this project
  const existingProject = await prisma.project.findFirst({
    where: {
      id: projectId,
      members: {
        some: {
          userId: userId,
          role: "TEAM_LEAD",
        },
      },
    },
  });

  if (!existingProject) {
    return null;
  }

  // Update project details
  const updatedProject = await prisma.project.update({
    where: {
      id: projectId,
    },
    data,
  });

  return updatedProject;
}



export async function deleteProject(
  projectId: string,
  userId: string
) {
  // Check whether the user is the TEAM_LEAD
  const project = await prisma.project.findFirst({
    where: {
      id: projectId,
      members: {
        some: {
          userId: userId,
          role: "TEAM_LEAD",
        },
      },
    },
  });

  if (!project) {
    return null;
  }

  // Delete the project
  await prisma.project.delete({
    where: {
      id: projectId,
    },
  });

  return project;
}



// export async function getProjectMembers(
//   projectId: string,
//   userId: string
// ) {
//   const members = await prisma.projectMember.findMany({
//     where: {
//       projectId,
//       project: {
//         members: {
//           some: {
//             userId,
//           },
//         },
//       },
//     },
//     select: {
//       id: true,
//       userId: true,
//       role: true,
//       joinedAt: true,
//       user: {
//         select: {
//           id: true,
//           name: true,
//           email: true,
//         },
//       },
//     },
//     orderBy: {
//       joinedAt: "asc",
//     },
//   });

//   return members;
// }



type AssignableProjectRole =
  | "DEVELOPER"
  | "TEACHER";

// Check whether the requesting user is a TEAM_LEAD
async function isTeamLead(
  projectId: string,
  userId: string
) {
  const membership = await prisma.projectMember.findUnique({
    where: {
      userId_projectId: {
        userId,
        projectId,
      },
    },
    select: {
      role: true,
    },
  });

  return membership?.role === "TEAM_LEAD";
}

// GET PROJECT MEMBERS
export async function getProjectMembers(
  projectId: string,
  userId: string
) {
  // Only project members can view the member list
  const isMember = await prisma.projectMember.findUnique({
    where: {
      userId_projectId: {
        userId,
        projectId,
      },
    },
  });

  if (!isMember) return null;

  const [members, activeCounts] = await Promise.all([
    prisma.projectMember.findMany({
      where: {
        projectId,
      },
      select: {
        id: true,
        userId: true,
        role: true,
        joinedAt: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
      orderBy: {
        joinedAt: "asc",
      },
    }),
    prisma.ticket.groupBy({
      by: ["assigneeId"],
      where: {
        projectId,
        assigneeId: { not: null },
        status: { in: [...ACTIVE_WORKLOAD_STATUSES] },
      },
      _count: { _all: true },
    }),
  ]);

  const countMap = new Map<string, number>();
  for (const row of activeCounts) {
    if (row.assigneeId) {
      countMap.set(row.assigneeId, row._count._all);
    }
  }

  return members.map((m) => {
    const activeTicketCount = countMap.get(m.userId) ?? 0;
    return {
      ...m,
      activeTicketCount,
      workloadLevel: classifyWorkloadLevel(activeTicketCount),
    };
  });
}

// ADD PROJECT MEMBER
export async function addProjectMember(
  projectId: string,
  requesterId: string,
  email: string,
  role: AssignableProjectRole = "DEVELOPER"
) {
  const allowed = await isTeamLead(projectId, requesterId);

  if (!allowed) {
    return { error: "FORBIDDEN" as const };
  }

  const user = await prisma.user.findUnique({
    where: {
      email: email.trim().toLowerCase(),
    },
    select: {
      id: true,
      name: true,
      email: true,
    },
  });

  if (!user) {
    return { error: "USER_NOT_FOUND" as const };
  }

  const member = await prisma.projectMember.create({
    data: {
      user: {
        connect: {
          id: user.id,
        },
      },
      project: {
        connect: {
          id: projectId,
        },
      },
      role,
    },
    select: {
      id: true,
      userId: true,
      role: true,
      joinedAt: true,
      user: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });

  return { member };
}


// UPDATE PROJECT MEMBER ROLE
export async function updateProjectMemberRole(
  projectId: string,
  memberId: string,
  requesterId: string,
  role: AssignableProjectRole
) {
  const allowed = await isTeamLead(projectId, requesterId);

  if (!allowed) {
    return { error: "FORBIDDEN" as const };
  }

  const targetMember = await prisma.projectMember.findFirst({
    where: {
      id: memberId,
      projectId,
    },
  });

  if (!targetMember) {
    return { error: "MEMBER_NOT_FOUND" as const };
  }

  // Protect project leadership
  if (targetMember.role === "TEAM_LEAD") {
    return { error: "CANNOT_MODIFY_TEAM_LEAD" as const };
  }

  const updatedMember = await prisma.projectMember.update({
    where: {
      id: memberId,
    },
    data: {
      role,
    },
    select: {
      id: true,
      userId: true,
      role: true,
      user: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });

  return { member: updatedMember };
}


// REMOVE PROJECT MEMBER
export async function removeProjectMember(
  projectId: string,
  memberId: string,
  requesterId: string
) {
  const allowed = await isTeamLead(projectId, requesterId);

  if (!allowed) {
    return { error: "FORBIDDEN" as const };
  }

  const targetMember = await prisma.projectMember.findFirst({
    where: {
      id: memberId,
      projectId,
    },
  });

  if (!targetMember) {
    return { error: "MEMBER_NOT_FOUND" as const };
  }

  // Prevent removal of project leadership
  if (targetMember.role === "TEAM_LEAD") {
    return { error: "CANNOT_REMOVE_TEAM_LEAD" as const };
  }

  await prisma.projectMember.delete({
    where: {
      id: memberId,
    },
  });

  return { success: true };
}



type FeatureStatus =
  | "PLANNED"
  | "IN_PROGRESS"
  | "COMPLETED";

type ManageFeatureResult<T> =
  | { feature: T }
  | { error: "FORBIDDEN" | "FEATURE_NOT_FOUND" };

const canManageFeatures = async (
  projectId: string,
  userId: string
) => {
  const membership = await prisma.projectMember.findUnique({
    where: {
      userId_projectId: {
        userId,
        projectId,
      },
    },
    select: {
      role: true,
    },
  });

  return (
    membership?.role === "TEAM_LEAD" ||
    membership?.role === "TEACHER"
  );
};

// GET - List project features
export async function getProjectFeatures(
  projectId: string,
  userId: string
) {
  const membership = await prisma.projectMember.findUnique({
    where: {
      userId_projectId: {
        userId,
        projectId,
      },
    },
  });

  if (!membership) return null;

  return prisma.feature.findMany({
    where: {
      projectId,
    },
    orderBy: {
      createdAt: "desc",
    },
    include: {
      createdBy: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
      _count: {
        select: {
          tickets: true,
        },
      },
    },
  });
}

// POST - Create feature
export async function createProjectFeature(
  projectId: string,
  userId: string,
  data: {
    name: string;
    description?: string | null;
  }
): Promise<ManageFeatureResult<any>> {
  const allowed = await canManageFeatures(projectId, userId);

  if (!allowed) {
    return { error: "FORBIDDEN" };
  }

  const feature = await prisma.feature.create({
    data: {
      name: data.name.trim(),
      description: data.description?.trim() || null,
      project: {
        connect: {
          id: projectId,
        },
      },
      createdBy: {
        connect: {
          id: userId,
        },
      },
    },
  });

  return { feature };
}

// PATCH - Update feature
export async function updateProjectFeature(
  projectId: string,
  featureId: string,
  userId: string,
  data: {
    name?: string;
    description?: string | null;
    status?: FeatureStatus;
  }
): Promise<ManageFeatureResult<any>> {
  const allowed = await canManageFeatures(projectId, userId);

  if (!allowed) {
    return { error: "FORBIDDEN" };
  }

  const existingFeature = await prisma.feature.findFirst({
    where: {
      id: featureId,
      projectId,
    },
  });

  if (!existingFeature) {
    return { error: "FEATURE_NOT_FOUND" };
  }

  const feature = await prisma.feature.update({
    where: {
      id: featureId,
    },
    data,
  });

  return { feature };
}

// DELETE - Delete feature
export async function deleteProjectFeature(
  projectId: string,
  featureId: string,
  userId: string
): Promise<ManageFeatureResult<any>> {
  const allowed = await canManageFeatures(projectId, userId);

  if (!allowed) {
    return { error: "FORBIDDEN" };
  }

  const existingFeature = await prisma.feature.findFirst({
    where: {
      id: featureId,
      projectId,
    },
  });

  if (!existingFeature) {
    return { error: "FEATURE_NOT_FOUND" };
  }

  const feature = await prisma.feature.delete({
    where: {
      id: featureId,
    },
  });

  return { feature };
}
