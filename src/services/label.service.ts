
import { prisma } from "@/lib/prisma";

const isProjectMember = async (
  projectId: string,
  userId: string
) => {
  return prisma.projectMember.findUnique({
    where: {
      userId_projectId: { userId, projectId },
    },
  });
};

// GET all labels in a project
export const getProjectLabels = async (
  projectId: string,
  userId: string
) => {
  const membership = await isProjectMember(projectId, userId);

  if (!membership) {
    return { error: "You are not a member of this project." };
  }

  const labels = await prisma.label.findMany({
    where: { projectId },
    include: {
      _count: { select: { tickets: true } },
    },
    orderBy: { name: "asc" },
  });

  return { labels };
};

// CREATE a label
export const createLabel = async (
  projectId: string,
  userId: string,
  name: string,
  color?: string
) => {
  const membership = await isProjectMember(projectId, userId);

  if (!membership) {
    return { error: "You are not a member of this project." };
  }

  if (!name?.trim()) {
    return { error: "Label name is required." };
  }

  if (color && !/^#[0-9A-Fa-f]{6}$/.test(color)) {
    return { error: "Color must be a valid hex color, e.g. #FF5733." };
  }

  const existing = await prisma.label.findUnique({
    where: {
      projectId_name: {
        projectId,
        name: name.trim(),
      },
    },
  });

  if (existing) {
    return { error: "A label with this name already exists." };
  }

  const label = await prisma.label.create({
    data: {
      name: name.trim(),
      color: color || null,
      projectId,
    },
  });

  return { label };
};

// UPDATE a label
export const updateLabel = async (
  projectId: string,
  labelId: string,
  userId: string,
  data: { name?: string; color?: string | null }
) => {
  const membership = await isProjectMember(projectId, userId);

  if (!membership) {
    return { error: "You are not a member of this project." };
  }

  const label = await prisma.label.findFirst({
    where: { id: labelId, projectId },
  });

  if (!label) return { error: "Label not found." };

  if (data.name !== undefined && !data.name.trim()) {
    return { error: "Label name cannot be empty." };
  }

  if (
    data.color &&
    !/^#[0-9A-Fa-f]{6}$/.test(data.color)
  ) {
    return { error: "Invalid hex color." };
  }

  const updatedLabel = await prisma.label.update({
    where: { id: labelId },
    data: {
      ...(data.name !== undefined && { name: data.name.trim() }),
      ...(data.color !== undefined && { color: data.color }),
    },
  });

  return { label: updatedLabel };
};

// DELETE a label
export const deleteLabel = async (
  projectId: string,
  labelId: string,
  userId: string
) => {
  const membership = await isProjectMember(projectId, userId);

  if (!membership) {
    return { error: "You are not a member of this project." };
  }

  if (!["TEAM_LEAD", "TEACHER"].includes(membership.role)) {
    return { error: "Only Team Leads and Teachers can delete labels." };
  }

  const label = await prisma.label.findFirst({
    where: { id: labelId, projectId },
  });

  if (!label) return { error: "Label not found." };

  await prisma.label.delete({
    where: { id: labelId },
  });

  return { message: "Label deleted successfully." };
};

// GET labels attached to a ticket
export const getTicketLabels = async (
  projectId: string,
  ticketId: string,
  userId: string
) => {
  const membership = await isProjectMember(projectId, userId);

  if (!membership) {
    return { error: "You are not a member of this project." };
  }

  const ticket = await prisma.ticket.findFirst({
    where: { id: ticketId, projectId },
    select: { id: true },
  });

  if (!ticket) return { error: "Ticket not found." };

  const labels = await prisma.ticketLabel.findMany({
    where: { ticketId },
    include: { label: true },
  });

  return { labels: labels.map((item) => item.label) };
};

// ATTACH a label to a ticket
export const attachLabelToTicket = async (
  projectId: string,
  ticketId: string,
  labelId: string,
  userId: string
) => {
  const membership = await isProjectMember(projectId, userId);

  if (!membership) {
    return { error: "You are not a member of this project." };
  }

  const [ticket, label] = await Promise.all([
    prisma.ticket.findFirst({
      where: { id: ticketId, projectId },
      select: { id: true },
    }),
    prisma.label.findFirst({
      where: { id: labelId, projectId },
      select: { id: true },
    }),
  ]);

  if (!ticket) return { error: "Ticket not found." };
  if (!label) return { error: "Label not found in this project." };

  const existing = await prisma.ticketLabel.findUnique({
    where: {
      ticketId_labelId: { ticketId, labelId },
    },
  });

  if (existing) {
    return { error: "Label is already attached to this ticket." };
  }

  await prisma.ticketLabel.create({
    data: { ticketId, labelId },
  });

  return { message: "Label attached successfully." };
};

// REMOVE a label from a ticket
export const removeLabelFromTicket = async (
  projectId: string,
  ticketId: string,
  labelId: string,
  userId: string
) => {
  const membership = await isProjectMember(projectId, userId);

  if (!membership) {
    return { error: "You are not a member of this project." };
  }

  const ticket = await prisma.ticket.findFirst({
    where: { id: ticketId, projectId },
    select: { id: true },
  });

  if (!ticket) return { error: "Ticket not found." };

  const deleted = await prisma.ticketLabel.deleteMany({
    where: { ticketId, labelId },
  });

  if (deleted.count === 0) {
    return { error: "Label is not attached to this ticket." };
  }

  return { message: "Label removed successfully." };
};
