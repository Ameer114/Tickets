"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  FileClock,
  FolderGit2,
  FolderKanban,
  GitPullRequest,
  GraduationCap,
  Shield,
  Users,
} from "lucide-react";
import { AdminGuard } from "@/components/admin/AdminGuard";
import {
  DonutBreakdownChart,
  ProjectProgressBarChart,
  TrendAreaChart,
} from "@/components/analytics/AnalyticsCharts";
import { GlobalRoleBadge } from "@/components/ui/Badge";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton, TableSkeleton } from "@/components/ui/Skeleton";
import { analyticsApi, type AdminAnalyticsResponse } from "@/lib/api";
import { ApiError } from "@/lib/api-client";

export default function AdminOverviewPage() {
  const [data, setData] = useState<AdminAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAdminOverview = useCallback(async () => {
    setError(null);
    try {
      const res = await analyticsApi.getAdminAnalytics();
      setData(res);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to load platform analytics."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadAdminOverview();
    });
    return () => {
      active = false;
    };
  }, [loadAdminOverview]);

  const statusSegments = useMemo(() => {
    if (!data) return [];
    const s = data.statusBreakdown;
    return [
      { key: "DONE", label: "Done", value: s.DONE ?? 0, color: "#10b981" },
      {
        key: "IN_PROGRESS",
        label: "In Progress",
        value: s.IN_PROGRESS ?? 0,
        color: "#f59e0b",
      },
      {
        key: "IN_REVIEW",
        label: "In Review",
        value: s.IN_REVIEW ?? 0,
        color: "#4f46e5",
      },
      { key: "TODO", label: "To Do", value: s.TODO ?? 0, color: "#3b82f6" },
      {
        key: "BACKLOG",
        label: "Backlog",
        value: s.BACKLOG ?? 0,
        color: "#64748b",
      },
      {
        key: "CANCELLED",
        label: "Cancelled",
        value: s.CANCELLED ?? 0,
        color: "#ef4444",
      },
    ];
  }, [data]);

  const prioritySegments = useMemo(() => {
    if (!data) return [];
    const p = data.priorityBreakdown;
    return [
      { key: "URGENT", label: "Urgent", value: p.URGENT ?? 0, color: "#ef4444" },
      { key: "HIGH", label: "High", value: p.HIGH ?? 0, color: "#f97316" },
      { key: "MEDIUM", label: "Medium", value: p.MEDIUM ?? 0, color: "#3b82f6" },
      { key: "LOW", label: "Low", value: p.LOW ?? 0, color: "#64748b" },
    ];
  }, [data]);

  const trendSeries = useMemo(
    () =>
      (data?.dailySeries ?? []).map((d) => ({
        date: d.date,
        primary: d.ticketsCreated,
        secondary: d.ticketsCompleted,
        tertiary: d.usersRegistered,
      })),
    [data]
  );

  const projectBars = useMemo(
    () =>
      (data?.projectProgress ?? []).slice(0, 8).map((p) => ({
        id: p.id,
        key: p.projectKey,
        name: p.name,
        done: p.doneTickets,
        inProgress: p.inProgressTickets,
        todo: p.todoTickets,
        overdue: p.overdueTickets,
        total: p.totalTickets,
        completionRate: p.completionRate,
        href: `/admin/projects`,
      })),
    [data]
  );

  return (
    <AdminGuard>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              Platform Analytics & Administration
            </h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Live cross-project completion, ticket velocity, overdue alerts, GitHub sync health, and governance logs.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/projects"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
            >
              All Projects
            </Link>
            <Link
              href="/admin/users"
              className="rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              Manage Users
            </Link>
          </div>
        </div>

        {loading ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-28 w-full rounded-xl" />
              ))}
            </div>
            <TableSkeleton rows={5} />
          </div>
        ) : error || !data ? (
          <ErrorState
            message={error ?? "Unable to load analytics."}
            onRetry={() => {
              setLoading(true);
              void loadAdminOverview();
            }}
          />
        ) : (
          <>
            {/* Top Platform KPI Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                  <span>Users</span>
                  <Users className="h-4 w-4 text-indigo-500" />
                </div>
                <p className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
                  {data.summary.totalUsers}
                </p>
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  {data.summary.totalTeachers} teachers · {data.summary.totalAdmins} admins
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                  <span>Projects</span>
                  <FolderKanban className="h-4 w-4 text-blue-500" />
                </div>
                <p className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
                  {data.summary.totalProjects}
                </p>
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  {data.summary.activeProjects} active across platform
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                  <span>Completion</span>
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                </div>
                <p className="mt-2 text-2xl font-semibold text-emerald-600 dark:text-emerald-400">
                  {data.summary.completionRate}%
                </p>
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  {data.summary.completedTickets}/{data.summary.totalTickets} tickets done
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                  <span>Overdue / Risk</span>
                  <AlertTriangle className="h-4 w-4 text-red-500" />
                </div>
                <p className="mt-2 text-2xl font-semibold text-red-600 dark:text-red-400">
                  {data.summary.overdueTickets}
                </p>
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  {data.summary.unassignedTickets} unassigned open
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                  <span>GitHub Sync</span>
                  <FolderGit2 className="h-4 w-4 text-purple-500" />
                </div>
                <p className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
                  {data.summary.activeRepos}
                </p>
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  {data.summary.githubSyncedProjects} projects opted in
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                  <span>Pull Requests</span>
                  <GitPullRequest className="h-4 w-4 text-amber-500" />
                </div>
                <p className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
                  {data.summary.openPullRequests + data.summary.mergedPullRequests}
                </p>
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  {data.summary.openPullRequests} open · {data.summary.mergedPullRequests} merged
                </p>
              </div>
            </div>

            {/* Dynamic Graphs Row 1: 14-Day Velocity Trend & Project Progress */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="lg:col-span-6">
                <TrendAreaChart
                  title="14-Day Platform Velocity"
                  subtitle="Real daily tickets created, completed, and user registrations"
                  data={trendSeries}
                  primaryLabel="Tickets Created"
                  secondaryLabel="Tickets Completed"
                  tertiaryLabel="New Users"
                />
              </div>

              <div className="lg:col-span-6">
                <ProjectProgressBarChart
                  title="Project Progress Overview"
                  subtitle={`Showing up to 8 of ${data.projectProgress.length} platform projects`}
                  projects={projectBars}
                />
              </div>
            </div>

            {/* Dynamic Graphs Row 2: Status & Priority Donuts */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <DonutBreakdownChart
                title="Platform Ticket Status Breakdown"
                subtitle="Across all projects and contributors"
                segments={statusSegments}
                centerLabel="Tickets"
              />
              <DonutBreakdownChart
                title="Ticket Priority Distribution"
                subtitle="Workload urgency profile across the platform"
                segments={prioritySegments}
                centerLabel="Tickets"
              />
            </div>

            {/* Governance Feeds */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-6">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-sm font-semibold">
                    <GraduationCap className="h-4 w-4 text-indigo-500" />
                    Recent User Registrations
                  </h2>
                  <Link
                    href="/admin/users"
                    className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    View all users
                  </Link>
                </div>

                <div className="divide-y divide-[var(--border-subtle)] text-xs">
                  {data.recentRegistrations.map((u) => (
                    <div
                      key={u.id}
                      className="flex items-center justify-between gap-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-[var(--text-primary)]">
                          {u.name || "Unnamed User"}
                        </p>
                        <p className="truncate text-[11px] text-[var(--text-secondary)]">
                          {u.email}
                        </p>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <GlobalRoleBadge role={u.globalRole} />
                        <span className="text-[11px] text-[var(--text-muted)]">
                          {new Date(u.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-6">
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FileClock className="h-4 w-4 text-indigo-500" />
                    <h2 className="text-sm font-semibold">
                      Recent Administrative Actions
                    </h2>
                  </div>
                  <Link
                    href="/admin/audit-logs"
                    className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    Audit Logs
                  </Link>
                </div>

                {data.recentAuditLogs.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[var(--text-muted)]">
                    No administrative role changes recorded yet.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)] text-xs">
                    {data.recentAuditLogs.slice(0, 6).map((log) => {
                      const meta = (log.metadata ?? {}) as {
                        previousRole?: string;
                        newRole?: string;
                      };
                      return (
                        <div
                          key={log.id}
                          className="flex items-center justify-between gap-3 py-2.5"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-[var(--text-primary)]">
                              <Shield className="mr-1 inline h-3 w-3 text-indigo-500" />
                              {log.actorName} updated {log.targetName}
                            </p>
                            <p className="text-[11px] text-[var(--text-secondary)]">
                              {meta.previousRole && meta.newRole
                                ? `${meta.previousRole} → ${meta.newRole}`
                                : log.action}
                            </p>
                          </div>
                          <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
                            {new Date(log.createdAt).toLocaleString()}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </AdminGuard>
  );
}
