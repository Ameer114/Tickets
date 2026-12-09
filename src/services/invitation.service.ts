
import { prisma } from "@/lib/prisma";
import { createNotification } from "@/services/notification.service";

const isTeamLead = async (projectId: string, userId: string) => {
  const member = await prisma.projectMember.findUnique({
    where: {
      userId_projectId: { userId, projectId },
    },
  });

  return member?.role === "TEAM_LEAD";
};

// Invite a user
export const createProjectInvitation = async (
  projectId: string,
  invitedById: string,
  email: string,
  role: "DEVELOPER" | "TEACHER" = "DEVELOPER"
) => {
  if (!(await isTeamLead(projectId, invitedById))) {
    return { error: "Only the Team Lead can invite users" };
  }

  const normalizedEmail = email.trim().toLowerCase();

  const project = await prisma.project.findUnique({
    where: { id: projectId },
  });

  if (!project) return { error: "Project not found" };

  const existingUser = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });

  if (existingUser) {
    const membership = await prisma.projectMember.findUnique({
      where: {
        userId_projectId: {
          userId: existingUser.id,
          projectId,
        },
      },
    });

    if (membership) {
      return { error: "User is already a project member" };
    }
  }

  const existingInvitation = await prisma.projectInvitation.findFirst({
    where: {
      projectId,
      email: normalizedEmail,
      status: "PENDING",
      expiresAt: { gt: new Date() },
    },
  });

  if (existingInvitation) {
    return { error: "A pending invitation already exists" };
  }

  const invitation = await prisma.projectInvitation.create({
    data: {
      projectId,
      invitedById,
      email: normalizedEmail,
      role,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
  });

  // Notify the invited user if an account already exists.
  if (existingUser) {
    await createNotification({
      userId: existingUser.id,
      type: "PROJECT_INVITATION",
      title: "Project invitation received",
      message: `You have been invited to join ${project.name}`,
      link: "/invitations",
      metadata: { invitationId: invitation.id, projectId },
    });
  }

  return { invitation };
};

// List invitations for a project
export const getProjectInvitations = async (
  projectId: string,
  userId: string
) => {
  if (!(await isTeamLead(projectId, userId))) {
    return { error: "Only the Team Lead can view invitations" };
  }

  return {
    invitations: await prisma.projectInvitation.findMany({
      where: { projectId },
      include: {
        invitedBy: {
          select: { id: true, name: true, email: true },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
  };
};

// Get invitations received by the logged-in user
export const getMyInvitations = async (userId: string) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });

  if (!user?.email) return { error: "User email not found" };

  return {
    invitations: await prisma.projectInvitation.findMany({
      where: {
        email: user.email.toLowerCase(),
        status: "PENDING",
        expiresAt: { gt: new Date() },
      },
      include: {
        project: {
          select: { id: true, name: true, projectKey: true },
        },
        invitedBy: {
          select: { id: true, name: true },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
  };
};

// Accept or reject an invitation
export const respondToInvitation = async (
  invitationId: string,
  userId: string,
  decision: "ACCEPTED" | "REJECTED"
) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });

  if (!user?.email) return { error: "User email not found" };

  return prisma.$transaction(async (tx) => {
    const invitation = await tx.projectInvitation.findFirst({
      where: {
        id: invitationId,
        email: user.email!.toLowerCase(),
        status: "PENDING",
      },
    });

    if (!invitation) {
      return { error: "Invitation not found or already processed" };
    }

    if (invitation.expiresAt <= new Date()) {
      await tx.projectInvitation.update({
        where: { id: invitationId },
        data: { status: "EXPIRED" },
      });

      return { error: "Invitation has expired" };
    }

    if (decision === "ACCEPTED") {
      await tx.projectMember.upsert({
        where: {
          userId_projectId: {
            userId,
            projectId: invitation.projectId,
          },
        },
        create: {
          userId,
          projectId: invitation.projectId,
          role: invitation.role,
        },
        update: {},
      });
    }

    await tx.projectInvitation.update({
      where: { id: invitationId },
      data: { status: decision },
    });

    return { success: true };
  });
};
