"use client";

import React from "react";
import Link from "next/link";
import { ArrowUpRight, Calendar, Tag, User } from "lucide-react";

type TicketRow = {
  id: string;
  key: string;
  title: string;
  description?: string | null;
  status: string;
  priority: string;
  type?: string;
  projectId: string;
  projectKey?: string;
  projectName?: string;
  dueDate?: string | null;
  assignee?: { id: string; name: string | null; email: string | null } | null;
  createdBy?: { id: string; name: string | null; email: string | null } | null;
  feature?: { id: string; name: string } | null;
  labels?: Array<{ id: string; name: string; color: string }>;
  commentCount?: number;
};

const STATUS_BADGE: Record<string, string> = {
  BACKLOG: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  TODO: "bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300",
  IN_PROGRESS:
    "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300",
  IN_REVIEW:
    "bg-purple-50 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300",
  DONE: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
  CANCELLED: "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300",
};

const PRIORITY_BADGE: Record<string, string> = {
  LOW: "text-slate-500",
  MEDIUM: "text-sky-600 dark:text-sky-400",
  HIGH: "text-amber-600 dark:text-amber-400",
  URGENT: "text-rose-600 font-semibold dark:text-rose-400",
};

export function TicketResultCard({
  cardType,
  data,
}: {
  cardType: string;
  data: Record<string, unknown>;
}) {
  if (cardType === "ticket_detail") {
    const t = data.ticket as TicketRow | undefined;
    if (!t) return null;

    return (
      <div className="mt-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                {t.key}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                  STATUS_BADGE[t.status] ?? STATUS_BADGE.BACKLOG
                }`}
              >
                {t.status}
              </span>
              <span
                className={`text-[10px] font-medium ${
                  PRIORITY_BADGE[t.priority] ?? ""
                }`}
              >
                {t.priority}
              </span>
              {t.type && (
                <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                  {t.type}
                </span>
              )}
            </div>
            <p className="mt-1 font-semibold text-[var(--text-primary)]">
              {t.title}
            </p>
          </div>
          {t.projectId && (
            <Link
              href={`/projects/${t.projectId}/tickets/${t.id}`}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] font-medium text-indigo-600 hover:bg-[var(--bg-subtle)] dark:text-indigo-400"
            >
              Open <ArrowUpRight className="h-3 w-3" />
            </Link>
          )}
        </div>

        {t.description && (
          <p className="mt-2 line-clamp-3 text-[11px] text-[var(--text-secondary)]">
            {t.description}
          </p>
        )}

        <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-muted)]">
          <span className="inline-flex items-center gap-1">
            <User className="h-3 w-3" />
            {t.assignee ? t.assignee.name || t.assignee.email : "Unassigned"}
          </span>
          {t.dueDate && (
            <span className="inline-flex items-center gap-1">
              <Calendar className="h-3 w-3" />
              {new Date(t.dueDate).toLocaleDateString()}
            </span>
          )}
          {Array.isArray(t.labels) && t.labels.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <Tag className="h-3 w-3" />
              {t.labels.map((l) => l.name).join(", ")}
            </span>
          )}
        </div>
      </div>
    );
  }

  const tickets = Array.isArray(data.tickets)
    ? (data.tickets as TicketRow[])
    : [];
  if (tickets.length === 0) return null;

  return (
    <div className="mt-2 space-y-1.5">
      {tickets.slice(0, 8).map((t) => (
        <Link
          key={t.id}
          href={`/projects/${t.projectId}/tickets/${t.id}`}
          className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs transition hover:border-indigo-400/60 hover:bg-[var(--bg-subtle)]/60"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                {t.key}
              </span>
              {t.projectName && (
                <span className="truncate text-[10px] text-[var(--text-muted)]">
                  · {t.projectName}
                </span>
              )}
            </div>
            <p className="truncate font-medium text-[var(--text-primary)]">
              {t.title}
            </p>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-[var(--text-muted)]">
              <span>{t.assignee ? t.assignee.name || t.assignee.email : "Unassigned"}</span>
              {t.dueDate && (
                <span>Due {new Date(t.dueDate).toLocaleDateString()}</span>
              )}
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-end gap-1">
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                STATUS_BADGE[t.status] ?? STATUS_BADGE.BACKLOG
              }`}
            >
              {t.status}
            </span>
            <span
              className={`text-[10px] ${PRIORITY_BADGE[t.priority] ?? ""}`}
            >
              {t.priority}
            </span>
          </div>
        </Link>
      ))}
      {tickets.length > 8 && (
        <p className="text-[11px] text-[var(--text-muted)]">
          Showing 8 of {tickets.length} tickets.
        </p>
      )}
    </div>
  );
}
