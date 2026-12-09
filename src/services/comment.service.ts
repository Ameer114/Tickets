
import { prisma } from "@/lib/prisma";

const isProjectMember = async (projectId: string, userId: string) => {
  return prisma.projectMember.findUnique({
    where: {
      userId_projectId: { userId, projectId },
    },
  });
};

const canManageComment = async (
  projectId: string,
  ticketId: string,
  commentId: string,
  userId: string
) => {
  const [comment, membership] = await Promise.all([
    prisma.comment.findFirst({
      where: {
        id: commentId,
        ticketId,
        ticket: { projectId },
      },
      select: { authorId: true },
    }),
    isProjectMember(projectId, userId),
  ]);

  if (!comment || !membership) return false;

  return (
    comment.authorId === userId ||
    membership.role === "TEAM_LEAD" ||
    membership.role === "TEACHER"
  );
};

export const getTicketComments = async (
  projectId: string,
  ticketId: string,
  userId: string
) => {
  const [membership, ticket] = await Promise.all([
    isProjectMember(projectId, userId),
    prisma.ticket.findFirst({
      where: { id: ticketId, projectId },
      select: { id: true },
    }),
  ]);

  if (!membership) {
    return { error: "You are not a member of this project." };
  }

  if (!ticket) return { error: "Ticket not found." };

  const comments = await prisma.comment.findMany({
    where: { ticketId },
    include: {
      author: {
        select: { id: true, name: true, email: true },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  return { comments };
};

export const createComment = async (
  projectId: string,
  ticketId: string,
  userId: string,
  content: string
) => {
  const membership = await isProjectMember(projectId, userId);

  if (!membership) {
    return { error: "You are not a member of this project." };
  }

  const ticket = await prisma.ticket.findFirst({
    where: { id: ticketId, projectId },
    select: { id: true, key: true },
  });

  if (!ticket) return { error: "Ticket not found." };

  if (!content?.trim()) {
    return { error: "Comment content cannot be empty." };
  }

  const result = await prisma.$transaction(async (tx) => {
    const comment = await tx.comment.create({
      data: {
        content: content.trim(),
        ticketId,
        authorId: userId,
      },
      include: {
        author: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    await tx.activityLog.create({
      data: {
        action: "COMMENT_ADDED",
        details: {
          commentId: comment.id,
          ticketKey: ticket.key,
        },
        projectId,
        ticketId,
        userId,
      },
    });

    return comment;
  });

  return { comment: result };
};

export const updateComment = async (
  projectId: string,
  ticketId: string,
  commentId: string,
  userId: string,
  content: string
) => {
  const allowed = await canManageComment(
    projectId,
    ticketId,
    commentId,
    userId
  );

  if (!allowed) {
    return {
      error: "Comment not found or you do not have permission to edit it.",
    };
  }

  if (!content?.trim()) {
    return { error: "Comment content cannot be empty." };
  }

  const comment = await prisma.$transaction(async (tx) => {
    const updated = await tx.comment.update({
      where: { id: commentId },
      data: { content: content.trim() },
      include: {
        author: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    await tx.activityLog.create({
      data: {
        action: "COMMENT_UPDATED",
        details: { commentId },
        projectId,
        ticketId,
        userId,
      },
    });

    return updated;
  });

  return { comment };
};

export const deleteComment = async (
  projectId: string,
  ticketId: string,
  commentId: string,
  userId: string
) => {
  const allowed = await canManageComment(
    projectId,
    ticketId,
    commentId,
    userId
  );

  if (!allowed) {
    return {
      error: "Comment not found or you do not have permission to delete it.",
    };
  }

  await prisma.$transaction(async (tx) => {
    await tx.comment.delete({
      where: { id: commentId },
    });

    await tx.activityLog.create({
      data: {
        action: "COMMENT_DELETED",
        details: { commentId },
        projectId,
        ticketId,
        userId,
      },
    });
  });

  return { message: "Comment deleted successfully." };
};
