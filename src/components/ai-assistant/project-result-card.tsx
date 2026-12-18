"use client";

import React from "react";
import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  Bell,
  FolderKanban,
  Layers,
  MessageSquare,
  Users,
} from "lucide-react";

type ProjectRow = {
  id: string;
  name: string;
  projectKey: string;
  description?: string | null;
  status: string;
  myRole?: string;
  githubSyncEnabled?: boolean;
  ticketCount?: number;
  memberCount?: number;
};

type MemberRow = {
  userId: string;
  name: string | null;
  email: string | null;
  role: string;
  activeTicketCount?: number;
};

type NotificationRow = {
  id: string;
  title: string;
  message?: string | null;
  link?: string | null;
  isRead: boolean;
  createdAt: string;
};

export function ProjectResultCard({
  cardType,
  data,
}: {
  cardType: string;
  data: Record<string, unknown>;
}) {
  if (cardType === "projects") {
    const projects = Array.isArray(data.projects)
      ? (data.projects as ProjectRow[])
      : [];
    if (projects.length === 0) return null;

    return (
      <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {projects.slice(0, 6).map((p) => (
          <Link
            key={p.id}
            href={`/projects/${p.id}`}
            className="flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 text-xs transition hover:border-indigo-400/60 hover:bg-[var(--bg-subtle)]/60"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                  <FolderKanban className="h-3 w-3" />
                  {p.projectKey}
                </span>
                {p.myRole && (
                  <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                    {p.myRole}
                  </span>
                )}
              </div>
              <p className="mt-1 truncate font-semibold text-[var(--text-primary)]">
                {p.name}
              </p>
            </div>
            <div className="mt-2 flex items-center justify-between text-[10px] text-[var(--text-muted)]">
              <span>
                {p.ticketCount ?? 0} tickets · {p.memberCount ?? 0} members
              </span>
              <ArrowUpRight className="h-3 w-3" />
            </div>
          </Link>
        ))}
      </div>
    );
  }

  if (cardType === "project_detail") {
    const p = data.project as ProjectRow | undefined;
    const stats = data.statistics as
      | {
          totalTickets?: number;
          completionRate?: number;
          byStatus?: Record<string, number>;
        }
      | undefined;
    const features = Array.isArray(data.features)
      ? (data.features as Array<{ id: string; name: string; status: string }>)
      : undefined;

    if (features && !p && !stats) {
      return (
        <div className="mt-2 space-y-1">
          {features.slice(0, 6).map((f) => (
            <div
              key={f.id}
              className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
            >
              <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                <Layers className="h-3.5 w-3.5 text-indigo-500" />
                {f.name}
              </span>
              <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                {f.status}
              </span>
            </div>
          ))}
        </div>
      );
    }

    if (!p && !stats) return null;

    return (
      <div className="mt-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs">
        {p && (
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="font-mono text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                {p.projectKey} · {p.status}
              </span>
              <p className="mt-0.5 font-semibold text-[var(--text-primary)]">
                {p.name}
              </p>
              {p.description && (
                <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                  {p.description}
                </p>
              )}
            </div>
            <Link
              href={`/projects/${p.id}`}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-indigo-600 hover:bg-[var(--bg-subtle)] dark:text-indigo-400"
            >
              Workspace <ArrowUpRight className="h-3 w-3" />
            </Link>
          </div>
        )}
        {stats && (
          <div className="mt-2 grid grid-cols-3 gap-2 border-t border-[var(--border-subtle)] pt-2 text-center">
            <div>
              <p className="text-[10px] text-[var(--text-muted)]">Total</p>
              <p className="font-semibold text-[var(--text-primary)]">
                {stats.totalTickets ?? 0}
              </p>
            </div>
            <div>
              <p className="text-[10px] text-[var(--text-muted)]">Completion</p>
              <p className="font-semibold text-emerald-600 dark:text-emerald-400">
                {stats.completionRate ?? 0}%
              </p>
            </div>
            <div>
              <p className="text-[10px] text-[var(--text-muted)]">In Progress</p>
              <p className="font-semibold text-amber-600 dark:text-amber-400">
                {stats.byStatus?.IN_PROGRESS ?? 0}
              </p>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (cardType === "members") {
    const members = Array.isArray(data.members)
      ? (data.members as MemberRow[])
      : [];
    if (members.length === 0) return null;

    return (
      <div className="mt-2 space-y-1">
        {members.slice(0, 8).map((m) => (
          <div
            key={m.userId}
            className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Users className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
              <span className="truncate font-medium text-[var(--text-primary)]">
                {m.name || m.email || m.userId}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {typeof m.activeTicketCount === "number" && (
                <span className="text-[10px] text-[var(--text-muted)]">
                  {m.activeTicketCount} active
                </span>
              )}
              <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                {m.role}
              </span>
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (cardType === "notifications") {
    const notifications = Array.isArray(data.notifications)
      ? (data.notifications as NotificationRow[])
      : [];
    if (notifications.length === 0) return null;

    return (
      <div className="mt-2 space-y-1">
        {notifications.slice(0, 6).map((n) => (
          <div
            key={n.id}
            className="flex items-start justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs"
          >
            <div className="flex items-start gap-2 min-w-0">
              <Bell
                className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                  n.isRead ? "text-[var(--text-muted)]" : "text-indigo-500"
                }`}
              />
              <div className="min-w-0">
                <p className="truncate font-medium text-[var(--text-primary)]">
                  {n.title}
                </p>
                {n.message && (
                  <p className="line-clamp-1 text-[11px] text-[var(--text-secondary)]">
                    {n.message}
                  </p>
                )}
              </div>
            </div>
            {!n.isRead && (
              <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-indigo-500" />
            )}
          </div>
        ))}
      </div>
    );
  }

  if (cardType === "comments") {
    const comments = Array.isArray(data.comments)
      ? (data.comments as Array<{
          id: string;
          content: string;
          author?: { name: string | null; email: string | null };
        }>)
      : [];
    if (comments.length === 0) return null;

    return (
      <div className="mt-2 space-y-1">
        {comments.slice(0, 5).map((c) => (
          <div
            key={c.id}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs"
          >
            <div className="flex items-center gap-1.5 text-[10px] font-medium text-[var(--text-muted)]">
              <MessageSquare className="h-3 w-3" />
              {c.author?.name || c.author?.email || "Member"}
            </div>
            <p className="mt-1 text-[11px] text-[var(--text-primary)]">
              {c.content}
            </p>
          </div>
        ))}
      </div>
    );
  }

  if (cardType === "activities") {
    const activities = Array.isArray(data.activities)
      ? (data.activities as Array<{
          id: string;
          action: string;
          createdAt: string;
        }>)
      : [];
    if (activities.length === 0) return null;

    return (
      <div className="mt-2 space-y-1">
        {activities.slice(0, 6).map((a) => (
          <div
            key={a.id}
            className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px]"
          >
            <span className="inline-flex items-center gap-1.5 text-[var(--text-primary)]">
              <Activity className="h-3 w-3 text-indigo-500" />
              {a.action}
            </span>
            <span className="text-[10px] text-[var(--text-muted)]">
              {new Date(a.createdAt).toLocaleDateString()}
            </span>
          </div>
        ))}
      </div>
    );
  }

  return null;
}
