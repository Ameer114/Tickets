
import { prisma } from "@/lib/prisma";

type GlobalRole = "USER" | "TEACHER" | "PLATFORM_ADMIN";

const isPlatformAdmin = async (userId: string) => {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { globalRole: true },
    });

    return user?.globalRole === "PLATFORM_ADMIN";
};

// List all platform users
export const getAllUsers = async (adminId: string) => {
    const allowed = await isPlatformAdmin(adminId);

    if (!allowed) {
        return {
            error: "Only Platform Admins can access user management.",
            status: 403,
        };
    }

    const users = await prisma.user.findMany({
        select: {
            id: true,
            name: true,
            email: true,
            globalRole: true,
            emailVerified: true,
            createdAt: true,
            memberships: {
                select: {
                    role: true,
                    project: {
                        select: {
                            id: true,
                            name: true,
                            projectKey: true,
                        },
                    },
                },
            },
        },
        orderBy: {
            createdAt: "desc",
        },
    });

    return { users };
};

// Change a user's global role
export const updateGlobalRole = async (
    adminId: string,
    targetUserId: string,
    newRole: GlobalRole
) => {
    const allowed = await isPlatformAdmin(adminId);

    if (!allowed) {
        return {
            error: "Only Platform Admins can change global roles.",
            status: 403,
        };
    }

    const validRoles: GlobalRole[] = [
        "USER",
        "TEACHER",
        "PLATFORM_ADMIN",
    ];

    if (!validRoles.includes(newRole)) {
        return {
            error: "Invalid global role.",
            status: 400,
        };
    }

    const targetUser = await prisma.user.findUnique({
        where: { id: targetUserId },
        select: {
            id: true,
            globalRole: true,
        },
    });

    if (!targetUser) {
        return {
            error: "User not found.",
            status: 404,
        };
    }

    // Prevent removing the final Platform Admin
    if (
        targetUser.globalRole === "PLATFORM_ADMIN" &&
        newRole !== "PLATFORM_ADMIN"
    ) {
        const adminCount = await prisma.user.count({
            where: {
                globalRole: "PLATFORM_ADMIN",
            },
        });

        if (adminCount <= 1) {
            return {
                error: "You cannot demote the last Platform Admin.",
                status: 400,
            };
        }
    }

    const updatedUser = await prisma.$transaction(async (tx) => {
        const user = await tx.user.update({
            where: { id: targetUserId },
            data: {
                globalRole: newRole,
            },
            select: {
                id: true,
                name: true,
                email: true,
                globalRole: true,
            },
        });

        await tx.adminAuditLog.create({
            data: {
                action: "GLOBAL_ROLE_UPDATED",
                actorId: adminId,
                targetUserId,
                metadata: {
                    previousRole: targetUser.globalRole,
                    newRole,
                },
            },
        });

        return user;
    });

    return {
        message: "User role updated successfully.",
        user: updatedUser,
    };
};
