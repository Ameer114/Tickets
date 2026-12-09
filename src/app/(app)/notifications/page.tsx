"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, Check, CheckCheck } from "lucide-react";
import { useToast } from "@/components/providers/ToastProvider";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { TableSkeleton } from "@/components/ui/Skeleton";
import { notificationApi, type NotificationItem } from "@/lib/api";
import { ApiError } from "@/lib/api-client";

export default function NotificationsPage() {
  const router = useRouter();
  const { toast } = useToast();

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await notificationApi.list(unreadOnly, 50);
      setNotifications(res.notifications);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load notifications."
      );
    } finally {
      setLoading(false);
    }
  }, [unreadOnly]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadNotifications();
    });
    return () => {
      active = false;
    };
  }, [loadNotifications]);

  const handleMarkRead = async (n: NotificationItem) => {
    if (!n.isRead) {
      await notificationApi.markRead(n.id);
      window.dispatchEvent(new Event("notifications:refresh"));
      await loadNotifications();
    }
    const meta = n.metadata as
      | { projectId?: string; ticketId?: string }
      | null
      | undefined;
    const target =
      n.link && n.link.startsWith("/")
        ? n.link
        : meta?.projectId && meta?.ticketId
          ? `/projects/${meta.projectId}?tab=board&ticket=${meta.ticketId}`
          : null;
    if (target) {
      router.push(target);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await notificationApi.markAllRead();
      window.dispatchEvent(new Event("notifications:refresh"));
      toast({ title: "All notifications marked as read", variant: "success" });
      await loadNotifications();
    } catch (err) {
      toast({
        title: "Failed to mark all read",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Notifications
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Stay up to date with ticket assignments, invitations, and join
            requests.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setUnreadOnly(false)}
              className={`rounded-md px-3 py-1.5 font-medium ${
                !unreadOnly
                  ? "bg-indigo-600 text-white"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setUnreadOnly(true)}
              className={`rounded-md px-3 py-1.5 font-medium ${
                unreadOnly
                  ? "bg-indigo-600 text-white"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              Unread
            </button>
          </div>

          <button
            type="button"
            onClick={handleMarkAllRead}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            Mark all as read
          </button>
        </div>
      </div>

      {loading ? (
        <TableSkeleton rows={6} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadNotifications} />
      ) : notifications.length === 0 ? (
        <EmptyState
          icon={Bell}
          title={unreadOnly ? "No unread notifications" : "No notifications yet"}
          description="Notifications triggered by ticket assignments, invitations, and project events will appear here."
        />
      ) : (
        <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          {notifications.map((n) => (
            <div
              key={n.id}
              onClick={() => handleMarkRead(n)}
              className={`flex cursor-pointer items-start justify-between gap-4 p-4 transition hover:bg-[var(--bg-subtle)]/50 ${
                !n.isRead ? "bg-indigo-50/40 dark:bg-indigo-950/20" : ""
              }`}
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge className="bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700">
                    {n.type.replaceAll("_", " ")}
                  </Badge>
                  <span className="text-sm font-semibold text-[var(--text-primary)]">
                    {n.title}
                  </span>
                  {!n.isRead && (
                    <span className="h-2 w-2 rounded-full bg-indigo-600" />
                  )}
                </div>
                {n.message && (
                  <p className="text-xs text-[var(--text-secondary)]">
                    {n.message}
                  </p>
                )}
                <p className="text-[11px] text-[var(--text-muted)]">
                  {new Date(n.createdAt).toLocaleString()}
                </p>
              </div>

              {!n.isRead && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    notificationApi.markRead(n.id).then(loadNotifications);
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                >
                  <Check className="h-3.5 w-3.5" />
                  Mark read
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
