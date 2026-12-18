"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Bell,
  CalendarClock,
  CheckCircle2,
  FolderKanban,
  ListTodo,
  Mail,
  Plus,
  Ticket as TicketIcon,
} from "lucide-react";
import { CreateProjectModal } from "@/components/projects/CreateProjectModal";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  GlobalRoleBadge,
  PriorityBadge,
  ProjectStatusBadge,
  TICKET_STATUS_LABEL,
  TicketStatusBadge,
} from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { CardGridSkeleton, Skeleton } from "@/components/ui/Skeleton";
import {
  invitationApi,
  notificationApi,
  projectApi,
  ticketApi,
  TICKET_STATUSES,
  type NotificationItem,
  type Project,
  type ProjectInvitation,
  type Ticket,
  type TicketActivity,
  type TicketStatus,
} from "@/lib/api";
import { ApiError } from "@/lib/api-client";

export default function DashboardPage() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [invitations, setInvitations] = useState<ProjectInvitation[]>([]);
  const [activities, setActivities] = useState<TicketActivity[]>([]);
  const [createOpen, setCreateOpen] = useState(false);

  const loadDashboard = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const [projRes, notifRes, invRes] = await Promise.all([
        projectApi.list(),
        notificationApi.list(false, 6),
        invitationApi.listMine(),
      ]);

      setProjects(projRes.projects);
      setNotifications(notifRes.notifications);
      setInvitations(invRes.invitations);

      const ticketLists = await Promise.all(
        projRes.projects.map((p) =>
          ticketApi
            .list(p.id)
            .then((r) => r.tickets)
            .catch(() => [] as Ticket[])
        )
      );
      const allTickets = ticketLists.flat();
      setTickets(allTickets);

      // Load real activity logs from the 6 most recently updated tickets
      const recentForActivity = [...allTickets]
        .sort(
          (a, b) =>
            new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        )
        .slice(0, 6);

      const actResults = await Promise.all(
        recentForActivity.map((t) =>
          ticketApi
            .listActivities(t.projectId, t.id)
            .then((r) => r.activities)
            .catch(() => [] as TicketActivity[])
        )
      );

      const mergedActivities = actResults
        .flat()
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        )
        .slice(0, 8);
      setActivities(mergedActivities);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load dashboard data."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadDashboard();
    });
    return () => {
      active = false;
    };
  }, [loadDashboard]);

  const metrics = useMemo(() => {
    const assigned = tickets.filter((t) => t.assigneeId === user?.id);
    const open = tickets.filter(
      (t) => t.status !== "DONE" && t.status !== "CANCELLED"
    );
    const inProgress = tickets.filter(
      (t) => t.assigneeId === user?.id && t.status === "IN_PROGRESS"
    );
    const inReview = tickets.filter((t) => t.status === "IN_REVIEW");
    const completed = tickets.filter((t) => t.status === "DONE");
    return {
      totalProjects: projects.length,
      assignedCount: assigned.length,
      openCount: open.length,
      inProgressCount: inProgress.length,
      inReviewCount: inReview.length,
      completedCount: completed.length,
    };
  }, [projects.length, tickets, user?.id]);

  const statusBreakdown = useMemo(() => {
    const counts: Record<TicketStatus, number> = {
      BACKLOG: 0,
      TODO: 0,
      IN_PROGRESS: 0,
      IN_REVIEW: 0,
      DONE: 0,
      CANCELLED: 0,
    };
    tickets.forEach((t) => {
      counts[t.status] += 1;
    });
    return counts;
  }, [tickets]);

  const upcomingDeadlines = useMemo(() => {
    return tickets
      .filter(
        (t) =>
          t.dueDate && t.status !== "DONE" && t.status !== "CANCELLED"
      )
      .sort(
        (a, b) =>
          new Date(a.dueDate!).getTime() - new Date(b.dueDate!).getTime()
      )
      .slice(0, 5);
  }, [tickets]);

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-14 w-72" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full rounded-xl" />
          ))}
        </div>
        <CardGridSkeleton count={3} />
      </div>
    );
  }

  if (error) {
    return <ErrorState message={error} onRetry={loadDashboard} />;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              Welcome back, {user?.name || user?.email}
            </h1>
            {user && <GlobalRoleBadge role={user.globalRole} />}
          </div>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Here is your live workspace overview across all projects and tickets.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" />
          New Project
        </button>
      </div>

      {/* Quick Mobile / Developer Navigation Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <Link
          href="/tasks"
          className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)] transition hover:border-indigo-500/40"
        >
          <span>My Tasks</span>
          <span className="rounded-md bg-indigo-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
            {metrics.assignedCount}
          </span>
        </Link>
        <Link
          href="/available-tasks"
          className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)] transition hover:border-indigo-500/40"
        >
          <span>Available Tickets</span>
          <ArrowRight className="h-3.5 w-3.5 text-indigo-500" />
        </Link>
        <Link
          href="/tasks?status=IN_REVIEW"
          className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)] transition hover:border-indigo-500/40"
        >
          <span>Pending Reviews</span>
          <span className="rounded-md bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-600 dark:text-amber-400">
            {metrics.inReviewCount}
          </span>
        </Link>
        <Link
          href="/settings?tab=integrations"
          className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)] transition hover:border-indigo-500/40"
        >
          <span>GitHub Link</span>
          <ArrowRight className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
        </Link>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
            <span>Total Projects</span>
            <FolderKanban className="h-4 w-4 text-indigo-500" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
            {metrics.totalProjects}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Active memberships
          </p>
        </div>

        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
            <span>Assigned Tickets</span>
            <ListTodo className="h-4 w-4 text-blue-500" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
            {metrics.assignedCount}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Assigned directly to you
          </p>
        </div>

        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
            <span>Open Tickets</span>
            <TicketIcon className="h-4 w-4 text-amber-500" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
            {metrics.openCount}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Across your projects
          </p>
        </div>

        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
            <span>Completed Tickets</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
            {metrics.completedCount}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Marked as Done
          </p>
        </div>
      </div>

      {/* Status Distribution Chart (Real Data) + Notifications/Invites */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Ticket Distribution by Status
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Calculated from {tickets.length} live tickets across your
                projects
              </p>
            </div>
            <Link
              href="/tasks"
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              My Tasks <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {tickets.length === 0 ? (
            <EmptyState
              icon={TicketIcon}
              title="No tickets yet"
              description="Create a project or open an existing project board to start tracking tickets."
            />
          ) : (
            <div className="space-y-3">
              {TICKET_STATUSES.map((st) => {
                const count = statusBreakdown[st];
                const pct =
                  tickets.length > 0
                    ? Math.round((count / tickets.length) * 100)
                    : 0;
                const barColor =
                  st === "DONE"
                    ? "bg-emerald-500"
                    : st === "IN_PROGRESS"
                      ? "bg-amber-500"
                      : st === "IN_REVIEW"
                        ? "bg-indigo-500"
                        : st === "TODO"
                          ? "bg-blue-500"
                          : st === "CANCELLED"
                            ? "bg-red-500"
                            : "bg-slate-400";
                return (
                  <div key={st} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[var(--text-primary)]">
                        {TICKET_STATUS_LABEL[st]}
                      </span>
                      <span className="font-mono text-[var(--text-secondary)]">
                        {count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                      <div
                        className={`h-full rounded-full ${barColor} transition-all duration-300`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Notifications & Pending Invitations */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-indigo-500" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Recent Notifications
                </h2>
              </div>
              <Link
                href="/notifications"
                className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                View all
              </Link>
            </div>

            {notifications.length === 0 ? (
              <p className="py-4 text-center text-xs text-[var(--text-muted)]">
                You are all caught up.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {notifications.slice(0, 4).map((n) => (
                  <div key={n.id} className="py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[var(--text-primary)]">
                        {n.title}
                      </span>
                      {!n.isRead && (
                        <span className="h-2 w-2 rounded-full bg-indigo-600" />
                      )}
                    </div>
                    {n.message && (
                      <p className="mt-0.5 line-clamp-1 text-[var(--text-secondary)]">
                        {n.message}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-indigo-500" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Pending Invitations
                </h2>
              </div>
              <Link
                href="/invitations"
                className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Manage ({invitations.length})
              </Link>
            </div>
            {invitations.length === 0 ? (
              <p className="py-2 text-xs text-[var(--text-muted)]">
                No pending project invitations.
              </p>
            ) : (
              <div className="space-y-2">
                {invitations.slice(0, 3).map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-medium text-[var(--text-primary)]">
                        {inv.project?.name ?? "Project"}
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        Role: {inv.role}
                      </p>
                    </div>
                    <Link
                      href="/invitations"
                      className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      Review
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Grid: Recent Projects, Upcoming Deadlines, Recent Activity */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Recent Projects */}
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Recent Projects
            </h2>
            <Link
              href="/projects"
              className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              All projects
            </Link>
          </div>
          {projects.length === 0 ? (
            <EmptyState
              icon={FolderKanban}
              title="No projects"
              description="Create a project or request to join one."
            />
          ) : (
            <div className="space-y-2.5">
              {projects.slice(0, 5).map((p) => (
                <Link
                  key={p.id}
                  href={`/projects/${p.id}`}
                  className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] p-3 transition hover:border-indigo-400"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                        {p.projectKey}
                      </span>
                      <span className="truncate text-sm font-medium text-[var(--text-primary)]">
                        {p.name}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                      {p.ticketCounter} tickets created
                    </p>
                  </div>
                  <ProjectStatusBadge status={p.status} />
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* Upcoming Deadlines */}
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="mb-3 flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-amber-500" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Upcoming Deadlines
            </h2>
          </div>
          {upcomingDeadlines.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--text-muted)]">
              No open tickets have a due date set.
            </p>
          ) : (
            <div className="space-y-2.5">
              {upcomingDeadlines.map((t) => (
                <Link
                  key={t.id}
                  href={`/projects/${t.projectId}?tab=board&ticket=${t.id}`}
                  className="block rounded-lg border border-[var(--border-subtle)] p-3 transition hover:border-indigo-400"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                      {t.key}
                    </span>
                    <PriorityBadge priority={t.priority} />
                  </div>
                  <p className="mt-1 truncate text-xs font-medium text-[var(--text-primary)]">
                    {t.title}
                  </p>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                    <TicketStatusBadge status={t.status} />
                    <span>Due {new Date(t.dueDate!).toLocaleDateString()}</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* Recent Activity */}
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="mb-3 flex items-center gap-2">
            <Activity className="h-4 w-4 text-indigo-500" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Recent Activity
            </h2>
          </div>
          {activities.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--text-muted)]">
              No ticket activity logged yet.
            </p>
          ) : (
            <div className="space-y-3">
              {activities.map((a) => (
                <div
                  key={a.id}
                  className="flex items-start gap-2.5 border-b border-[var(--border-subtle)] pb-2.5 text-xs last:border-0"
                >
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500" />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-[var(--text-primary)]">
                      {a.action.replaceAll("_", " ")}
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {a.user?.name || a.user?.email || "System"} ·{" "}
                      {new Date(a.createdAt).toLocaleString()}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <CreateProjectModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={loadDashboard}
      />
    </div>
  );
}
