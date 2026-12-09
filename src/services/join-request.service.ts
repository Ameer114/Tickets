
import { prisma } from "@/lib/prisma";
import { createNotification } from "@/services/notification.service";

const canReviewRequests = async (
  projectId: string,
  userId: string
) => {
  const member = await prisma.projectMember.findUnique({
    where: {
      userId_projectId: { userId, projectId },
    },
  });

  return member?.role === "TEAM_LEAD";
};

// User requests access to a project
export const createJoinRequest = async (
  projectId: string,
  userId: string,
  message?: string
) => {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: {
      members: {
        where: { role: "TEAM_LEAD" },
        select: { userId: true },
      },
    },
  });

  if (!project) return { error: "Project not found" };

  const membership = await prisma.projectMember.findUnique({
    where: {
      userId_projectId: { userId, projectId },
    },
  });

  if (membership) {
    return { error: "You are already a project member" };
  }

  const existingRequest = await prisma.projectJoinRequest.findUnique({
    where: {
      projectId_userId: { projectId, userId },
    },
  });

  if (existingRequest?.status === "PENDING") {
    return { error: "You already have a pending join request" };
  }

  const joinRequest = await prisma.projectJoinRequest.upsert({
    where: {
      projectId_userId: { projectId, userId },
    },
    create: {
      projectId,
      userId,
      message,
    },
    update: {
      message,
      status: "PENDING",
      reviewedById: null,
      reviewedAt: null,
    },
  });

  // Notify the project's Team Lead.
  const teamLeadId = project.members[0]?.userId;

  if (teamLeadId && teamLeadId !== userId) {
    await createNotification({
      userId: teamLeadId,
      type: "SYSTEM",
      title: "New project join request",
      message: `Someone requested to join ${project.name}`,
      link: `/projects/${projectId}/join-requests`,
      metadata: { joinRequestId: joinRequest.id, projectId },
    });
  }

  return { joinRequest };
};

// View requests for a project
export const getProjectJoinRequests = async (
  projectId: string,
  userId: string
) => {
  if (!(await canReviewRequests(projectId, userId))) {
    return { error: "Only the Team Lead can view join requests" };
  }

  return {
    joinRequests: await prisma.projectJoinRequest.findMany({
      where: { projectId },
      include: {
        user: {
          select: { id: true, name: true, email: true },
        },
        reviewedBy: {
          select: { id: true, name: true },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
  };
};

// Approve or reject a join request
export const reviewJoinRequest = async (
  projectId: string,
  requestId: string,
  reviewerId: string,
  decision: "APPROVED" | "REJECTED"
) => {
  if (!(await canReviewRequests(projectId, reviewerId))) {
    return { error: "Only the Team Lead can review requests" };
  }

  return prisma.$transaction(async (tx) => {
    const joinRequest = await tx.projectJoinRequest.findFirst({
      where: {
        id: requestId,
        projectId,
        status: "PENDING",
      },
    });

    if (!joinRequest) {
      return { error: "Join request not found or already processed" };
    }

    if (decision === "APPROVED") {
      await tx.projectMember.upsert({
        where: {
          userId_projectId: {
            userId: joinRequest.userId,
            projectId,
          },
        },
        create: {
          userId: joinRequest.userId,
          projectId,
          role: "DEVELOPER",
        },
        update: {},
      });
    }

    await tx.projectJoinRequest.update({
      where: { id: requestId },
      data: {
        status: decision,
        reviewedById: reviewerId,
        reviewedAt: new Date(),
      },
    });

    await tx.notification.create({
      data: {
        userId: joinRequest.userId,
        type: "JOIN_REQUEST_UPDATED",
        title: decision === "APPROVED"
          ? "Join request approved"
          : "Join request rejected",
        message: decision === "APPROVED"
          ? "Your request to join the project was approved"
          : "Your request to join the project was rejected",
        link: `/projects/${projectId}`,
        metadata: { projectId, requestId },
      },
    });

    return { success: true };
  });
};
