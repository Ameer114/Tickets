
import { prisma } from "@/lib/prisma";

const TICKET_TYPES = ["TASK", "BUG", "STORY"] as const;
const TICKET_STATUSES = [
    "BACKLOG",
    "TODO",
    "IN_PROGRESS",
    "IN_REVIEW",
    "DONE",
    "CANCELLED",
] as const;
const TICKET_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;

type TicketType = (typeof TICKET_TYPES)[number];
type TicketStatus = (typeof TICKET_STATUSES)[number];
type TicketPriority = (typeof TICKET_PRIORITIES)[number];

type CreateTicketInput = {
    title: string;
    description?: string;
    type?: TicketType;
    priority?: TicketPriority;
    featureId?: string | null;
    assigneeId?: string | null;
    dueDate?: string | null;
};

type UpdateTicketInput = {
    title?: string;
    description?: string | null;
    type?: TicketType;
    status?: TicketStatus;
    priority?: TicketPriority;
    featureId?: string | null;
    assigneeId?: string | null;
    dueDate?: string | null;
};

const isProjectMember = async (projectId: string, userId: string) => {
    return prisma.projectMember.findUnique({
        where: {
            userId_projectId: { userId, projectId },
        },
    });
};

const getManagedTicketContext = async (
    ticketId: string,
    projectId: string,
    userId: string
) => {
    const [ticket, membership] = await Promise.all([
        prisma.ticket.findFirst({
            where: { id: ticketId, projectId },
            select: { createdById: true, assigneeId: true },
        }),
        isProjectMember(projectId, userId),
    ]);

    if (!ticket || !membership) return null;

    const allowed =
        membership.role === "TEAM_LEAD" ||
        membership.role === "TEACHER" ||
        ticket.createdById === userId ||
        ticket.assigneeId === userId;

    if (!allowed) return null;

    return { ticket, membership };
};

const validateReferences = async (
    projectId: string,
    featureId?: string | null,
    assigneeId?: string | null
) => {
    if (featureId) {
        const feature = await prisma.feature.findFirst({
            where: { id: featureId, projectId },
            select: { id: true },
        });

        if (!feature) return "Feature does not belong to this project.";
    }

    if (assigneeId) {
        const member = await isProjectMember(projectId, assigneeId);

        if (!member) return "Assignee must be a member of this project.";
    }

    return null;
};

export const getProjectTickets = async (
    projectId: string,
    userId: string
) => {
    const membership = await isProjectMember(projectId, userId);

    if (!membership) {
        return { error: "You are not a member of this project." };
    }

    const tickets = await prisma.ticket.findMany({
        where: { projectId },
        include: {
            createdBy: { select: { id: true, name: true, email: true } },
            assignee: { select: { id: true, name: true, email: true } },
            feature: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
    });

    return { tickets };
};

export const getTicketById = async (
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
        include: {
            createdBy: { select: { id: true, name: true, email: true } },
            assignee: { select: { id: true, name: true, email: true } },
            feature: { select: { id: true, name: true } },
        },
    });

    if (!ticket) return { error: "Ticket not found." };

    return { ticket };
};

export const createTicket = async (
    projectId: string,
    userId: string,
    data: CreateTicketInput
) => {
    const membership = await isProjectMember(projectId, userId);

    if (!membership) {
        return { error: "You are not a member of this project.", status: 403 };
    }

    if (membership.role !== "TEAM_LEAD") {
        return { error: "Only the Team Lead can create tickets.", status: 403 };
    }

    if (!data.title?.trim()) {
        return { error: "Ticket title is required." };
    }

    if (data.type && !TICKET_TYPES.includes(data.type)) {
        return { error: "Invalid ticket type." };
    }

    if (data.priority && !TICKET_PRIORITIES.includes(data.priority)) {
        return { error: "Invalid ticket priority." };
    }

    const referenceError = await validateReferences(
        projectId,
        data.featureId,
        data.assigneeId
    );

    if (referenceError) return { error: referenceError };

    if (data.dueDate && Number.isNaN(Date.parse(data.dueDate))) {
        return { error: "Invalid due date." };
    }

    const ticket = await prisma.$transaction(async (tx) => {
        // Atomically reserve the next number for this project.
        const project = await tx.project.update({
            where: { id: projectId },
            data: { ticketCounter: { increment: 1 } },
            select: { projectKey: true, ticketCounter: true },
        });

        const key = `${project.projectKey}-${project.ticketCounter}`;

        const created = await tx.ticket.create({
            data: {
                key,
                ticketNumber: project.ticketCounter,
                title: data.title.trim(),
                description: data.description?.trim() || null,
                type: data.type ?? "TASK",
                priority: data.priority ?? "MEDIUM",
                projectId,
                createdById: userId,
                featureId: data.featureId || null,
                assigneeId: data.assigneeId || null,
                dueDate: data.dueDate ? new Date(data.dueDate) : null,
            },
            include: {
                assignee: { select: { id: true, name: true, email: true } },
                feature: { select: { id: true, name: true } },
            },
        });

        if (created.assigneeId && created.assigneeId !== userId) {
            await tx.notification.create({
                data: {
                    userId: created.assigneeId,
                    type: "TICKET_ASSIGNED",
                    title: "Ticket assigned to you",
                    message: `You were assigned ${created.key}: ${created.title}.`,
                    link: `/projects/${projectId}/tickets/${created.id}`,
                    metadata: {
                        ticketId: created.id,
                        projectId,
                        assigneeId: created.assigneeId,
                    },
                },
            });
        }

        return created;
    });

    return { ticket };
};

export const updateTicket = async (
    projectId: string,
    ticketId: string,
    userId: string,
    data: UpdateTicketInput
) => {
    const context = await getManagedTicketContext(ticketId, projectId, userId);

    if (!context) {
        return {
            error: "Ticket not found or you do not have permission to update it.",
            status: 403,
        };
    }

    const { ticket: existingTicket, membership } = context;

    if (data.assigneeId !== undefined) {
        const requestedAssigneeId = data.assigneeId || null;
        if (
            requestedAssigneeId !== existingTicket.assigneeId &&
            membership.role !== "TEAM_LEAD"
        ) {
            return {
                error: "Only the Team Lead can change the ticket assignee.",
                status: 403,
            };
        }
    }

    if (data.title !== undefined && !data.title.trim()) {
        return { error: "Ticket title cannot be empty." };
    }

    if (data.type && !TICKET_TYPES.includes(data.type)) {
        return { error: "Invalid ticket type." };
    }

    if (data.status && !TICKET_STATUSES.includes(data.status)) {
        return { error: "Invalid ticket status." };
    }

    if (data.priority && !TICKET_PRIORITIES.includes(data.priority)) {
        return { error: "Invalid ticket priority." };
    }

    const referenceError = await validateReferences(
        projectId,
        data.featureId,
        data.assigneeId
    );

    if (referenceError) return { error: referenceError };

    if (data.dueDate && Number.isNaN(Date.parse(data.dueDate))) {
        return { error: "Invalid due date." };
    }

    const updateData = {
        ...(data.title !== undefined && { title: data.title.trim() }),
        ...(data.description !== undefined && {
            description: data.description?.trim() || null,
        }),
        ...(data.type !== undefined && { type: data.type }),
        ...(data.status !== undefined && { status: data.status }),
        ...(data.priority !== undefined && { priority: data.priority }),
        ...(data.featureId !== undefined && {
            featureId: data.featureId || null,
        }),
        ...(data.assigneeId !== undefined && {
            assigneeId: data.assigneeId || null,
        }),
        ...(data.dueDate !== undefined && {
            dueDate: data.dueDate ? new Date(data.dueDate) : null,
        }),
    };

    const ticket = await prisma.$transaction(async (tx) => {
        const updated = await tx.ticket.update({
            where: { id: ticketId },
            data: updateData,
            include: {
                assignee: { select: { id: true, name: true, email: true } },
                feature: { select: { id: true, name: true } },
            },
        });

        if (
            data.assigneeId !== undefined &&
            updated.assigneeId &&
            updated.assigneeId !== existingTicket.assigneeId &&
            updated.assigneeId !== userId
        ) {
            await tx.notification.create({
                data: {
                    userId: updated.assigneeId,
                    type: "TICKET_ASSIGNED",
                    title: "Ticket assigned to you",
                    message: `You were assigned ${updated.key}: ${updated.title}.`,
                    link: `/projects/${projectId}/tickets/${updated.id}`,
                    metadata: {
                        ticketId: updated.id,
                        projectId,
                        assigneeId: updated.assigneeId,
                    },
                },
            });
        }

        return updated;
    });

    return { ticket };
};

export const deleteTicket = async (
    projectId: string,
    ticketId: string,
    userId: string
) => {
    const membership = await isProjectMember(projectId, userId);

    if (!membership) {
        return { error: "You are not a member of this project." };
    }

    if (!["TEAM_LEAD", "TEACHER"].includes(membership.role)) {
        return { error: "Only Team Leads and Teachers can delete tickets." };
    }

    const ticket = await prisma.ticket.findFirst({
        where: { id: ticketId, projectId },
        select: { id: true },
    });

    if (!ticket) return { error: "Ticket not found." };

    await prisma.ticket.delete({
        where: { id: ticketId },
    });

    return { message: "Ticket deleted successfully." };
};




// Get unassigned tickets that developers can pick
export const getAvailableTickets = async (
    projectId: string,
    userId: string
) => {
    const membership = await prisma.projectMember.findFirst({
        where: {
            projectId,
            userId,
            role: "DEVELOPER",
        },
    });

    if (!membership) {
        return {
            error: "Only project developers can view available tickets.",
            status: 403,
        };
    }

    const tickets = await prisma.ticket.findMany({
        where: {
            projectId,
            assigneeId: null,
            status: {
                notIn: ["DONE", "CANCELLED"],
            },
        },
        include: {
            feature: true,
            createdBy: {
                select: {
                    id: true,
                    name: true,
                    email: true,
                },
            },
        },
        orderBy: [
            { priority: "desc" },
            { createdAt: "asc" },
        ],
    });

    return { tickets };
};

// Developer manually claims an unassigned ticket
export const claimTicket = async (
    projectId: string,
    ticketId: string,
    userId: string
) => {
    return await prisma.$transaction(async (tx) => {
        // 1. Verify developer membership
        const membership = await tx.projectMember.findFirst({
            where: {
                projectId,
                userId,
                role: "DEVELOPER",
            },
        });

        if (!membership) {
            return {
                error: "Only project developers can claim tickets.",
                status: 403,
            };
        }

        // 2. Check whether the ticket exists
        const ticket = await tx.ticket.findFirst({
            where: {
                id: ticketId,
                projectId,
            },
        });

        if (!ticket) {
            return {
                error: "Ticket not found in this project.",
                status: 404,
            };
        }

        if (ticket.assigneeId) {
            return {
                error: "This ticket has already been assigned.",
                status: 409,
            };
        }

        // 3. Atomic assignment
        // Only succeeds if the ticket is still unassigned.
        const assignment = await tx.ticket.updateMany({
            where: {
                id: ticketId,
                projectId,
                assigneeId: null,
            },
            data: {
                assigneeId: userId,
            },
        });

        if (assignment.count === 0) {
            return {
                error: "Someone else has already claimed this ticket.",
                status: 409,
            };
        }

        // 4. Fetch updated ticket
        const updatedTicket = await tx.ticket.findUnique({
            where: { id: ticketId },
            include: {
                assignee: {
                    select: {
                        id: true,
                        name: true,
                        email: true,
                    },
                },
                feature: true,
            },
        });

        // 5. Record activity
        await tx.activityLog.create({
            data: {
                action: "TICKET_SELF_ASSIGNED",
                details: {
                    message: "Developer picked this ticket manually.",
                    ticketKey: ticket.key,
                },
                projectId,
                ticketId,
                userId,
            },
        });

        // 6. Notify ticket creator (unless they claimed it themselves)
        if (ticket.createdById !== userId) {
            await tx.notification.create({
                data: {
                    userId: ticket.createdById,
                    type: "TICKET_ASSIGNED",
                    title: "Ticket assigned",
                    message: `${ticket.key} has been picked by a developer.`,
                    link: `/projects/${projectId}/tickets/${ticketId}`,
                    metadata: {
                        ticketId,
                        projectId,
                        assigneeId: userId,
                    },
                },
            });
        }

        return {
            success: true,
            ticket: updatedTicket,
        };
    });
};
