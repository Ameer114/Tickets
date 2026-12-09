"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpDown, ListTodo } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  PriorityBadge,
  TICKET_STATUS_LABEL,
  TicketStatusBadge,
  TicketTypeBadge,
} from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { TableSkeleton } from "@/components/ui/Skeleton";
import {
  projectApi,
  ticketApi,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  type Project,
  type Ticket,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/api";
import { ApiError } from "@/lib/api-client";

export default function MyTasksPage() {
  const { user } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<TicketStatus | "ALL">(
    "ALL"
  );
  const [priorityFilter, setPriorityFilter] = useState<TicketPriority | "ALL">(
    "ALL"
  );
  const [projectFilter, setProjectFilter] = useState<string>("ALL");
  const [dueSort, setDueSort] = useState<"asc" | "desc" | "none">("asc");

  const loadTasks = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const projRes = await projectApi.list();
      setProjects(projRes.projects);

      const ticketLists = await Promise.all(
        projRes.projects.map((p) =>
          ticketApi
            .list(p.id)
            .then((r) => r.tickets)
            .catch(() => [] as Ticket[])
        )
      );

      const assigned = ticketLists
        .flat()
        .filter((t) => t.assigneeId === user.id);
      setTickets(assigned);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load your tasks."
      );
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadTasks();
    });
    return () => {
      active = false;
    };
  }, [loadTasks]);

  const projectMap = useMemo(
    () => Object.fromEntries(projects.map((p) => [p.id, p])),
    [projects]
  );

  const filtered = useMemo(() => {
    const list = tickets.filter((t) => {
      if (statusFilter !== "ALL" && t.status !== statusFilter) return false;
      if (priorityFilter !== "ALL" && t.priority !== priorityFilter)
        return false;
      if (projectFilter !== "ALL" && t.projectId !== projectFilter)
        return false;
      return true;
    });

    if (dueSort === "none") return list;

    return [...list].sort((a, b) => {
      if (!a.dueDate && !b.dueDate) return 0;
      if (!a.dueDate) return 1;
      if (!b.dueDate) return -1;
      const diff =
        new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
      return dueSort === "asc" ? diff : -diff;
    });
  }, [tickets, statusFilter, priorityFilter, projectFilter, dueSort]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          My Tasks
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Tickets assigned to you across all your projects.
        </p>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
        <select
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs"
        >
          <option value="ALL">All Projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.projectKey} · {p.name}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as TicketStatus | "ALL")
          }
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs"
        >
          <option value="ALL">All Statuses</option>
          {TICKET_STATUSES.map((st) => (
            <option key={st} value={st}>
              {TICKET_STATUS_LABEL[st]}
            </option>
          ))}
        </select>

        <select
          value={priorityFilter}
          onChange={(e) =>
            setPriorityFilter(e.target.value as TicketPriority | "ALL")
          }
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs"
        >
          <option value="ALL">All Priorities</option>
          {TICKET_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() =>
            setDueSort((prev) =>
              prev === "asc" ? "desc" : prev === "desc" ? "none" : "asc"
            )
          }
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
        >
          <ArrowUpDown className="h-3.5 w-3.5" />
          Due Date: {dueSort === "asc" ? "Earliest" : dueSort === "desc" ? "Latest" : "Default"}
        </button>
      </div>

      {loading ? (
        <TableSkeleton rows={6} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadTasks} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={ListTodo}
          title="No assigned tasks"
          description="You have no tickets matching the current filters. Check Available Tasks to claim unassigned work."
          action={
            <Link
              href="/available-tasks"
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              Browse Available Tasks
            </Link>
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
              <tr>
                <th className="px-4 py-3 font-semibold">Key</th>
                <th className="px-4 py-3 font-semibold">Title</th>
                <th className="px-4 py-3 font-semibold">Project</th>
                <th className="px-4 py-3 font-semibold">Type</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Priority</th>
                <th className="px-4 py-3 font-semibold">Due Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {filtered.map((t) => {
                const proj = projectMap[t.projectId];
                return (
                  <tr
                    key={t.id}
                    className="transition hover:bg-[var(--bg-subtle)]/50"
                  >
                    <td className="px-4 py-3 font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                      <Link
                        href={`/projects/${t.projectId}?tab=board&ticket=${t.id}`}
                      >
                        {t.key}
                      </Link>
                    </td>
                    <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                      <Link
                        href={`/projects/${t.projectId}?tab=board&ticket=${t.id}`}
                        className="hover:underline"
                      >
                        {t.title}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-[var(--text-secondary)]">
                      {proj ? `${proj.projectKey} · ${proj.name}` : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <TicketTypeBadge type={t.type} />
                    </td>
                    <td className="px-4 py-3">
                      <TicketStatusBadge status={t.status} />
                    </td>
                    <td className="px-4 py-3">
                      <PriorityBadge priority={t.priority} />
                    </td>
                    <td className="px-4 py-3 text-[var(--text-muted)]">
                      {t.dueDate
                        ? new Date(t.dueDate).toLocaleDateString()
                        : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
