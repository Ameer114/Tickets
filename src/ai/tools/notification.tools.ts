import { z } from "zod";
import { tool } from "@langchain/core/tools";
import { prisma } from "@/lib/prisma";
import {
  getNotifications,
  getUnreadNotificationCount,
  markAllNotificationsAsRead,
  markNotificationAsRead,
} from "@/services/notification.service";
import type { AgentContext } from "../middleware/auth-context";
import { toolFailure, toolSuccess } from "../utils/errors";
import type { AgentToolRegistration } from "./types";

export function buildNotificationTools(
  ctx: AgentContext
): AgentToolRegistration[] {
  const getMyNotificationsTool = tool(
    async ({ unreadOnly, limit }) => {
      const [notifications, unreadCount] = await Promise.all([
        getNotifications(ctx.userId, Boolean(unreadOnly), limit ?? 20),
        getUnreadNotificationCount(ctx.userId),
      ]);

      return JSON.stringify(
        toolSuccess(
          `You have ${unreadCount} unread notification(s) (${notifications.length} shown).`,
          {
            unreadCount,
            notifications: notifications.map((n) => ({
              id: n.id,
              type: n.type,
              title: n.title,
              message: n.message,
              link: n.link,
              isRead: n.isRead,
              createdAt: n.createdAt.toISOString(),
            })),
          },
          "notifications"
        )
      );
    },
    {
      name: "get_my_notifications",
      description: "Get recent notifications for the authenticated user.",
      schema: z.object({
        unreadOnly: z.boolean().optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
    }
  );

  const getUnreadNotificationsTool = tool(
    async ({ limit }) => {
      const [notifications, unreadCount] = await Promise.all([
        getNotifications(ctx.userId, true, limit ?? 20),
        getUnreadNotificationCount(ctx.userId),
      ]);

      return JSON.stringify(
        toolSuccess(
          `You have ${unreadCount} unread notification(s).`,
          {
            unreadCount,
            notifications: notifications.map((n) => ({
              id: n.id,
              type: n.type,
              title: n.title,
              message: n.message,
              link: n.link,
              isRead: n.isRead,
              createdAt: n.createdAt.toISOString(),
            })),
          },
          "notifications"
        )
      );
    },
    {
      name: "get_unread_notifications",
      description: "Get unread notifications and unread count.",
      schema: z.object({
        limit: z.number().int().min(1).max(50).optional(),
      }),
    }
  );

  const markReadSchema = z.object({
    notificationId: z.string().min(1),
  });

  const markNotificationReadTool = tool(
    async () =>
      JSON.stringify(
        toolFailure(
          "Approval workflow must execute mark_notification_read.",
          "CONFLICT"
        )
      ),
    {
      name: "mark_notification_read",
      description:
        "Mark a single notification as read. Requires user confirmation.",
      schema: markReadSchema,
    }
  );

  const markAllReadSchema = z.object({
    confirmAll: z.boolean().optional(),
  });

  const markAllReadTool = tool(
    async () =>
      JSON.stringify(
        toolFailure(
          "Approval workflow must execute mark_all_notifications_read.",
          "CONFLICT"
        )
      ),
    {
      name: "mark_all_notifications_read",
      description:
        "Mark all unread notifications as read. Requires user confirmation.",
      schema: markAllReadSchema,
    }
  );

  return [
    { tool: getMyNotificationsTool, requiresApproval: false },
    { tool: getUnreadNotificationsTool, requiresApproval: false },
    {
      tool: markNotificationReadTool,
      requiresApproval: true,
      describeApproval: async (rawArgs) => {
        const parsed = markReadSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return {
            allowed: false,
            errorMessage: "Notification ID is required.",
            actionLabel: "Mark Notification Read",
            targetSummary: "Invalid",
          };
        }
        const notif = await prisma.notification.findFirst({
          where: { id: parsed.data.notificationId, userId: ctx.userId },
          select: { id: true, title: true, isRead: true },
        });
        if (!notif) {
          return {
            allowed: false,
            errorMessage: "Notification not found.",
            actionLabel: "Mark Notification Read",
            targetSummary: parsed.data.notificationId,
          };
        }
        return {
          allowed: true,
          actionLabel: "Mark Notification as Read",
          targetSummary: notif.title,
          sanitizedArgs: { notificationId: notif.id, title: notif.title },
        };
      },
      executeAuthorized: async (sanitized) => {
        const { notificationId, title } = sanitized as {
          notificationId: string;
          title: string;
        };
        const res = await markNotificationAsRead(notificationId, ctx.userId);
        if ("error" in res) {
          return toolFailure(res.error ?? "Not found.", "NOT_FOUND");
        }
        return toolSuccess(`Marked "${title}" as read.`, { notificationId });
      },
    },
    {
      tool: markAllReadTool,
      requiresApproval: true,
      describeApproval: async () => {
        const unreadCount = await getUnreadNotificationCount(ctx.userId);
        if (unreadCount === 0) {
          return {
            allowed: false,
            errorMessage: "You do not have any unread notifications.",
            actionLabel: "Mark All Notifications Read",
            targetSummary: "0 unread",
          };
        }
        return {
          allowed: true,
          actionLabel: "Mark All Notifications as Read",
          targetSummary: `${unreadCount} unread notification(s)`,
          sanitizedArgs: { expectedCount: unreadCount },
        };
      },
      executeAuthorized: async () => {
        const res = await markAllNotificationsAsRead(ctx.userId);
        return toolSuccess(`Marked ${res.count} notification(s) as read.`, {
          updatedCount: res.count,
        });
      },
    },
  ];
}
