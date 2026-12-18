
import { prisma } from "@/lib/prisma";
import type { NotificationType } from "@/generated/prisma/client";
import { sendWebPushToUsers } from "@/services/push.service";
import { sendTelegramTicketNotifications } from "@/services/telegram.service";

export type CreateNotificationInput = {
  userId: string;
  type: NotificationType;
  title: string;
  message?: string;
  link?: string;
  metadata?: Record<string, unknown>;
};

export const dispatchExternalNotifications = (
  notifications: CreateNotificationInput[]
) => {
  if (notifications.length === 0) return;

  for (const notification of notifications) {
    void sendWebPushToUsers([notification.userId], {
      title: notification.title,
      body: notification.message,
      url: notification.link,
      tag: notification.type,
    });
  }

  void sendTelegramTicketNotifications(notifications).catch((err) => {
    console.error(
      "[Telegram Notification Dispatch] Error:",
      err instanceof Error ? err.message : "Unknown error"
    );
  });
};

// Create one notification
export const createNotification = async (
  data: CreateNotificationInput
) => {
  const created = await prisma.notification.create({
    data: {
      userId: data.userId,
      type: data.type,
      title: data.title,
      message: data.message,
      link: data.link,
      metadata: data.metadata
        ? JSON.parse(JSON.stringify(data.metadata))
        : undefined,
    },
  });

  dispatchExternalNotifications([data]);

  return created;
};

// Create notifications for multiple users
export const createNotifications = async (
  notifications: CreateNotificationInput[]
) => {
  if (notifications.length === 0) return;

  const result = await prisma.notification.createMany({
    data: notifications.map((notification) => ({
      userId: notification.userId,
      type: notification.type,
      title: notification.title,
      message: notification.message,
      link: notification.link,
      metadata: notification.metadata
        ? JSON.parse(JSON.stringify(notification.metadata))
        : undefined,
    })),
  });

  dispatchExternalNotifications(notifications);

  return result;
};

// Get notifications for a user
export const getNotifications = async (
  userId: string,
  unreadOnly = false,
  limit = 20
) => {
  return prisma.notification.findMany({
    where: {
      userId,
      ...(unreadOnly && { isRead: false }),
    },
    orderBy: {
      createdAt: "desc",
    },
    take: Math.min(Math.max(limit, 1), 50),
  });
};

// Get unread notification count
export const getUnreadNotificationCount = async (
  userId: string
) => {
  return prisma.notification.count({
    where: {
      userId,
      isRead: false,
    },
  });
};

// Mark one notification as read
export const markNotificationAsRead = async (
  notificationId: string,
  userId: string
) => {
  const result = await prisma.notification.updateMany({
    where: {
      id: notificationId,
      userId,
    },
    data: {
      isRead: true,
    },
  });

  if (result.count === 0) {
    return { error: "Notification not found" };
  }

  return { success: true };
};

// Mark all notifications as read
export const markAllNotificationsAsRead = async (
  userId: string
) => {
  return prisma.notification.updateMany({
    where: {
      userId,
      isRead: false,
    },
    data: {
      isRead: true,
    },
  });
};
