
import { prisma } from "@/lib/prisma";

export const getTicketActivity = async (
  projectId: string,
  ticketId: string,
  userId: string
) => {
  const membership = await prisma.projectMember.findUnique({
    where: {
      userId_projectId: { userId, projectId },
    },
  });

  if (!membership) {
    return { error: "You are not a member of this project." };
  }

  const ticket = await prisma.ticket.findFirst({
    where: { id: ticketId, projectId },
    select: { id: true },
  });

  if (!ticket) return { error: "Ticket not found." };

  const activities = await prisma.activityLog.findMany({
    where: {
      projectId,
      ticketId,
    },
    include: {
      user: {
        select: { id: true, name: true, email: true },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return { activities };
};
