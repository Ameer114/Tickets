import { apiFetch } from "@/lib/api-client";
import type { NotificationItem } from "./types";

export const notificationApi = {
  list: (unreadOnly = false, limit = 25) =>
    apiFetch<{ notifications: NotificationItem[] }>(
      `/api/notifications?unreadOnly=${unreadOnly}&limit=${limit}`
    ),

  unreadCount: () =>
    apiFetch<{ unreadCount: number }>("/api/notifications/unread-count"),

  markRead: (notificationId: string) =>
    apiFetch<{ message: string }>(`/api/notifications/${notificationId}`, {
      method: "PATCH",
    }),

  markAllRead: () =>
    apiFetch<{ message: string; updatedCount: number }>(
      "/api/notifications/read-all",
      { method: "PATCH" }
    ),
};
