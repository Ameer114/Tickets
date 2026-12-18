
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
    ACTIVE_WORKLOAD_STATUSES,
    selectLeastBusyDeveloper,
    type DeveloperWorkloadCandidate,
} from "@/lib/auto-assign";
import {
    createNotification,
    dispatchExternalNotifications,
} from "@/services/notification.service";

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
    githubBranchEnabled?: boolean;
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
            select: { projectKey: true, ticketCounter: true, githubSyncEnabled: true },
        });

        const key = `${project.projectKey}-${project.ticketCounter}`;
        const branchEnabled = project.githubSyncEnabled
            ? data.githubBranchEnabled ?? true
            : false;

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
                githubBranchEnabled: branchEnabled,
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

    if (ticket.assigneeId && ticket.assigneeId !== userId) {
        dispatchExternalNotifications([
            {
                userId: ticket.assigneeId,
                type: "TICKET_ASSIGNED",
                title: "Ticket assigned to you",
                message: `You were assigned ${ticket.key}: ${ticket.title}.`,
                link: `/projects/${projectId}/tickets/${ticket.id}`,
            },
        ]);
    }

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

    if (
        data.assigneeId !== undefined &&
        ticket.assigneeId &&
        ticket.assigneeId !== existingTicket.assigneeId &&
        ticket.assigneeId !== userId
    ) {
        dispatchExternalNotifications([
            {
                userId: ticket.assigneeId,
                type: "TICKET_ASSIGNED",
                title: "Ticket assigned to you",
                message: `You were assigned ${ticket.key}: ${ticket.title}.`,
                link: `/projects/${projectId}/tickets/${ticket.id}`,
            },
        ]);
    }

    return {
        ticket,
        previousAssigneeId: existingTicket.assigneeId,
    };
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




// Get unassigned tickets that project members can claim
export const getAvailableTickets = async (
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
    });

    if (!membership) {
        return {
            error: "Only members of this project can view available tickets.",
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

// Project member manually claims an unassigned ticket
export const claimTicket = async (
    projectId: string,
    ticketId: string,
    userId: string
) => {
    const outcome = await prisma.$transaction(async (tx) => {
        // 1. Verify project membership (any member role can claim unassigned tickets)
        const membership = await tx.projectMember.findUnique({
            where: {
                userId_projectId: {
                    userId,
                    projectId,
                },
            },
        });

        if (!membership) {
            return {
                error: "Only members of this project can claim available tickets.",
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
            success: true as const,
            ticket: updatedTicket,
            notifyCreatorId: ticket.createdById !== userId ? ticket.createdById : null,
            ticketKey: ticket.key,
        };
    });

    if ("error" in outcome) {
        return outcome;
    }

    if (outcome.notifyCreatorId && outcome.ticket) {
        dispatchExternalNotifications([
            {
                userId: outcome.notifyCreatorId,
                type: "TICKET_ASSIGNED",
                title: "Ticket assigned",
                message: `${outcome.ticketKey} has been picked by a developer.`,
                link: `/projects/${projectId}/tickets/${ticketId}`,
            },
        ]);
    }

    return {
        success: true,
        ticket: outcome.ticket,
    };
};

// Release an assigned ticket back to the available queue
export const releaseTicket = async (
    projectId: string,
    ticketId: string,
    userId: string
) => {
    return await prisma.$transaction(async (tx) => {
        const membership = await tx.projectMember.findUnique({
            where: {
                userId_projectId: {
                    userId,
                    projectId,
                },
            },
        });

        if (!membership) {
            return {
                error: "You are not a member of this project.",
                status: 403,
            };
        }

        const ticket = await tx.ticket.findFirst({
            where: { id: ticketId, projectId },
        });

        if (!ticket) {
            return {
                error: "Ticket not found in this project.",
                status: 404,
            };
        }

        if (!ticket.assigneeId) {
            return {
                error: "This ticket is already unassigned.",
                status: 409,
            };
        }

        const isTeamLead = membership.role === "TEAM_LEAD";
        const isCurrentAssignee = ticket.assigneeId === userId;

        if (!isTeamLead && !isCurrentAssignee) {
            return {
                error: "Only the assigned developer or Team Lead can release this ticket.",
                status: 403,
            };
        }

        const previousAssigneeId = ticket.assigneeId;

        const released = await tx.ticket.updateMany({
            where: {
                id: ticketId,
                projectId,
                assigneeId: previousAssigneeId,
            },
            data: {
                assigneeId: null,
            },
        });

        if (released.count === 0) {
            return {
                error: "Ticket assignment changed concurrently. Please refresh.",
                status: 409,
            };
        }

        const updatedTicket = await tx.ticket.findUnique({
            where: { id: ticketId },
            include: {
                assignee: {
                    select: { id: true, name: true, email: true },
                },
                feature: true,
            },
        });

        await tx.activityLog.create({
            data: {
                action: "TICKET_RELEASED",
                details: {
                    message: "Ticket released back to the available queue.",
                    ticketKey: ticket.key,
                    previousAssigneeId,
                },
                projectId,
                ticketId,
                userId,
            },
        });

        // Notify Team Leads if a developer released their ticket
        const leads = await tx.projectMember.findMany({
            where: { projectId, role: "TEAM_LEAD" },
            select: { userId: true },
        });

        const recipients = new Set<string>(
            leads.map((l) => l.userId).filter((id) => id !== userId)
        );
        if (previousAssigneeId !== userId) {
            recipients.add(previousAssigneeId);
        }

        if (recipients.size > 0) {
            await tx.notification.createMany({
                data: Array.from(recipients).map((recipientId) => ({
                    userId: recipientId,
                    type: "TICKET_ASSIGNED" as const,
                    title: "Ticket released",
                    message: `${ticket.key}: ${ticket.title} was released back to available tasks.`,
                    link: `/projects/${projectId}/tickets/${ticketId}`,
                    metadata: {
                        ticketId,
                        projectId,
                        previousAssigneeId,
                    },
                })),
            });
        }

        return {
            success: true,
            ticket: updatedTicket,
            previousAssigneeId,
        };
    });
};

// Automatically assign an unassigned ticket to the eligible DEVELOPER with lowest active workload
export const autoAssignTicket = async (
    projectId: string,
    ticketId: string,
    requesterId: string
) => {
    const MAX_SERIALIZATION_RETRIES = 3;

    type TxResult =
        | { error: string; status: number }
        | {
              success: true;
              ticket: NonNullable<Awaited<ReturnType<typeof prisma.ticket.findUnique>>>;
              selectedDeveloper: DeveloperWorkloadCandidate;
              workloads: DeveloperWorkloadCandidate[];
              teamLeadRecipients: string[];
          };

    let outcome: TxResult | null = null;

    for (let attempt = 1; attempt <= MAX_SERIALIZATION_RETRIES; attempt++) {
        try {
            outcome = await prisma.$transaction(
                async (tx) => {
                    // 1. Verify requester permission (only Team Lead can assign tickets)
                    const requesterMembership = await tx.projectMember.findUnique({
                        where: {
                            userId_projectId: {
                                userId: requesterId,
                                projectId,
                            },
                        },
                    });

                    if (!requesterMembership || requesterMembership.role !== "TEAM_LEAD") {
                        return {
                            error: "Only the Team Lead can automatically assign tickets.",
                            status: 403,
                        };
                    }

                    // 2. Verify target ticket belongs to project & is eligible
                    const ticket = await tx.ticket.findFirst({
                        where: { id: ticketId, projectId },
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

                    if (ticket.status === "DONE" || ticket.status === "CANCELLED") {
                        return {
                            error: "Completed or cancelled tickets cannot be auto-assigned.",
                            status: 400,
                        };
                    }

                    // 3. Retrieve active project DEVELOPER members ONLY (exclude TEAM_LEAD & TEACHER)
                    const developerMembers = await tx.projectMember.findMany({
                        where: {
                            projectId,
                            role: "DEVELOPER",
                        },
                        include: {
                            user: {
                                select: { id: true, name: true, email: true },
                            },
                        },
                    });

                    if (developerMembers.length === 0) {
                        return {
                            error: "No eligible developers are available for automatic assignment.",
                            status: 400,
                        };
                    }

                    const devUserIds = developerMembers.map((m) => m.userId);

                    // 4. Calculate active assigned tickets per developer in THIS project only
                    const [activeGroups, ticketMaxDates, autoLogs] = await Promise.all([
                        tx.ticket.groupBy({
                            by: ["assigneeId"],
                            where: {
                                projectId,
                                assigneeId: { in: devUserIds },
                                status: { in: [...ACTIVE_WORKLOAD_STATUSES] },
                            },
                            _count: { _all: true },
                        }),
                        tx.ticket.groupBy({
                            by: ["assigneeId"],
                            where: {
                                projectId,
                                assigneeId: { in: devUserIds },
                            },
                            _max: { updatedAt: true },
                        }),
                        tx.activityLog.findMany({
                            where: {
                                projectId,
                                action: {
                                    in: ["TICKET_AUTO_ASSIGNED", "TICKET_SELF_ASSIGNED"],
                                },
                            },
                            select: {
                                action: true,
                                userId: true,
                                createdAt: true,
                                details: true,
                            },
                            orderBy: { createdAt: "desc" },
                            take: 200,
                        }),
                    ]);

                    const activeCountMap = new Map<string, number>();
                    for (const row of activeGroups) {
                        if (row.assigneeId) {
                            activeCountMap.set(row.assigneeId, row._count._all);
                        }
                    }

                    const lastAssignedMap = new Map<string, Date>();
                    for (const row of ticketMaxDates) {
                        if (row.assigneeId && row._max.updatedAt) {
                            lastAssignedMap.set(row.assigneeId, row._max.updatedAt);
                        }
                    }

                    for (const log of autoLogs) {
                        let targetId: string | null = null;
                        if (log.action === "TICKET_SELF_ASSIGNED") {
                            targetId = log.userId;
                        } else if (
                            log.details &&
                            typeof log.details === "object" &&
                            "newAssigneeId" in log.details &&
                            typeof (log.details as { newAssigneeId?: unknown }).newAssigneeId === "string"
                        ) {
                            targetId = (log.details as { newAssigneeId: string }).newAssigneeId;
                        }
                        if (targetId && devUserIds.includes(targetId)) {
                            const existing = lastAssignedMap.get(targetId);
                            if (!existing || log.createdAt > existing) {
                                lastAssignedMap.set(targetId, log.createdAt);
                            }
                        }
                    }

                    const workloads: DeveloperWorkloadCandidate[] = developerMembers.map((m) => ({
                        userId: m.userId,
                        name: m.user.name,
                        email: m.user.email,
                        activeTicketCount: activeCountMap.get(m.userId) ?? 0,
                        lastAssignedAt: lastAssignedMap.get(m.userId) ?? null,
                    }));

                    const winner = selectLeastBusyDeveloper(workloads);
                    if (!winner) {
                        return {
                            error: "No eligible developers are available for automatic assignment.",
                            status: 400,
                        };
                    }

                    // 5. Atomic conditional assignment to prevent concurrent double-assignment
                    const assigned = await tx.ticket.updateMany({
                        where: {
                            id: ticketId,
                            projectId,
                            assigneeId: null,
                            status: { notIn: ["DONE", "CANCELLED"] },
                        },
                        data: {
                            assigneeId: winner.userId,
                        },
                    });

                    if (assigned.count === 0) {
                        return {
                            error: "This ticket has already been assigned.",
                            status: 409,
                        };
                    }

                    const updatedTicket = await tx.ticket.findUnique({
                        where: { id: ticketId },
                        include: {
                            assignee: {
                                select: { id: true, name: true, email: true },
                            },
                            feature: {
                                select: { id: true, name: true },
                            },
                        },
                    });

                    if (!updatedTicket) {
                        return {
                            error: "Ticket not found after update.",
                            status: 404,
                        };
                    }

                    const devDisplayName =
                        winner.name || winner.email || "Developer";
                    const assignedAt = new Date().toISOString();

                    // 6. Record detailed workload-balancing activity log
                    await tx.activityLog.create({
                        data: {
                            action: "TICKET_AUTO_ASSIGNED",
                            details: {
                                message: `Ticket automatically assigned to ${devDisplayName} based on workload balancing.`,
                                ticketId: updatedTicket.id,
                                ticketKey: updatedTicket.key,
                                previousAssigneeId: null,
                                newAssigneeId: winner.userId,
                                newAssigneeName: devDisplayName,
                                requestedById: requesterId,
                                assignmentMethod: "AUTO",
                                assignedAt,
                                workloadAtAssignment: winner.activeTicketCount,
                            },
                            projectId,
                            ticketId: updatedTicket.id,
                            userId: requesterId,
                        },
                    });

                    const leads = await tx.projectMember.findMany({
                        where: { projectId, role: "TEAM_LEAD" },
                        select: { userId: true },
                    });

                    return {
                        success: true as const,
                        ticket: updatedTicket,
                        selectedDeveloper: winner,
                        workloads,
                        teamLeadRecipients: leads
                            .map((l) => l.userId)
                            .filter((id) => id !== requesterId && id !== winner.userId),
                    };
                },
                {
                    isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
                }
            );
            break;
        } catch (err) {
            const isSerializationConflict =
                typeof err === "object" &&
                err !== null &&
                "code" in err &&
                (err as { code?: string }).code === "P2034";

            if (isSerializationConflict && attempt < MAX_SERIALIZATION_RETRIES) {
                continue;
            }
            throw err;
        }
    }

    if (!outcome) {
        return {
            error: "Auto-assign could not complete due to concurrent updates. Please try again.",
            status: 409,
        };
    }

    if ("error" in outcome) {
        return outcome;
    }

    // 7. Send in-app + web-push notifications via NotificationService
    const { ticket, selectedDeveloper, teamLeadRecipients } = outcome;
    const devLabel = selectedDeveloper.name || selectedDeveloper.email || "Developer";

    await createNotification({
        userId: selectedDeveloper.userId,
        type: "TICKET_ASSIGNED",
        title: "New ticket assigned to you",
        message: `${ticket.key} - ${ticket.title} has been automatically assigned to you based on your current workload.`,
        link: `/projects/${projectId}/tickets/${ticket.id}`,
        metadata: {
            ticketId: ticket.id,
            projectId,
            assigneeId: selectedDeveloper.userId,
            assignmentMethod: "AUTO",
            workloadAtAssignment: selectedDeveloper.activeTicketCount,
        },
    });

    await Promise.all(
        teamLeadRecipients.map((leadId) =>
            createNotification({
                userId: leadId,
                type: "TICKET_ASSIGNED",
                title: `${ticket.key} auto-assigned`,
                message: `${ticket.key} was automatically assigned to ${devLabel} (${selectedDeveloper.activeTicketCount} active tickets).`,
                link: `/projects/${projectId}/tickets/${ticket.id}`,
                metadata: {
                    ticketId: ticket.id,
                    projectId,
                    assigneeId: selectedDeveloper.userId,
                    assignmentMethod: "AUTO",
                },
            })
        )
    );

    return outcome;
};
