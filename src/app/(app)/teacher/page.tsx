"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  FolderKanban,
  GitPullRequest,
  GraduationCap,
  Layers,
  Loader2,
  Megaphone,
  Search,
  Send,
  ShieldAlert,
  Users,
} from "lucide-react";
import {
  DonutBreakdownChart,
  ProjectProgressBarChart,
  TrendAreaChart,
} from "@/components/analytics/AnalyticsCharts";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { ProjectRoleBadge, ProjectStatusBadge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Modal } from "@/components/ui/Modal";
import { Skeleton, TableSkeleton } from "@/components/ui/Skeleton";
import {
  analyticsApi,
  type TeacherAnalyticsResponse,
  type TeacherStudentReview,
} from "@/lib/api";
import { ApiError } from "@/lib/api-client";

export default function TeacherAnalyticsPage() {
  const { user } = useAuth();
  const { toast } = useToast();

  const [data, setData] = useState<TeacherAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [selectedProjectId, setSelectedProjectId] = useState<string>("ALL");
  const [riskFilter, setRiskFilter] = useState<
    "ALL" | "At Risk" | "Needs Attention" | "On Track"
  >("ALL");
  const [studentSearch, setStudentSearch] = useState("");

  // Warning modal
  const [warnTarget, setWarnTarget] = useState<TeacherStudentReview | null>(null);
  const [warnTicketId, setWarnTicketId] = useState("");
  const [warnSeverity, setWarnSeverity] = useState<
    "NOTICE" | "WARNING" | "URGENT"
  >("WARNING");
  const [warnMessage, setWarnMessage] = useState("");
  const [sendingWarning, setSendingWarning] = useState(false);

  const loadAnalytics = useCallback(async () => {
    setError(null);
    try {
      const res = await analyticsApi.getTeacherAnalytics();
      setData(res);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to load teacher supervision analytics."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadAnalytics();
    });
    return () => {
      active = false;
    };
  }, [user, loadAnalytics]);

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

  const trendData = useMemo(
    () =>
      (data?.dailySeries ?? []).map((d) => ({
        date: d.date,
        primary: d.ticketsCreated,
        secondary: d.ticketsCompleted,
      })),
    [data]
  );

  const projectBars = useMemo(
    () =>
      (data?.projects ?? []).map((p) => ({
        id: p.id,
        key: p.projectKey,
        name: p.name,
        done: p.doneTickets,
        inProgress: p.inProgressTickets,
        todo: p.todoTickets,
        overdue: p.overdueTickets,
        total: p.totalTickets,
        completionRate: p.completionRate,
        href: `/projects/${p.id}`,
      })),
    [data]
  );

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return (data?.students ?? []).filter((s) => {
      if (selectedProjectId !== "ALL" && s.projectId !== selectedProjectId) {
        return false;
      }
      if (riskFilter !== "ALL" && s.riskLevel !== riskFilter) {
        return false;
      }
      if (
        q &&
        !(s.name ?? "").toLowerCase().includes(q) &&
        !(s.email ?? "").toLowerCase().includes(q) &&
        !s.projectKey.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [data, selectedProjectId, riskFilter, studentSearch]);

  const openWarnModal = (student: TeacherStudentReview) => {
    setWarnTarget(student);
    setWarnTicketId(student.overdueTickets[0]?.id ?? "");
    setWarnSeverity(student.overdueCount > 0 ? "URGENT" : "WARNING");
    setWarnMessage(
      student.overdueCount > 0
        ? `Please update status on your ${student.overdueCount} overdue ticket(s) in ${student.projectName} and prioritize completion.`
        : `Please review your open tickets in ${student.projectName} and post an update.`
    );
  };

  const handleSendWarning = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!warnTarget) return;
    setSendingWarning(true);
    try {
      const res = await analyticsApi.sendTeacherWarning({
        projectId: warnTarget.projectId,
        targetUserId: warnTarget.userId,
        ticketId: warnTicketId || null,
        severity: warnSeverity,
        message: warnMessage,
      });
      toast({
        title: "Warning sent",
        description: res.message,
        variant: "success",
      });
      setWarnTarget(null);
      setWarnMessage("");
      await loadAnalytics();
      window.dispatchEvent(new Event("notifications:refresh"));
    } catch (err) {
      toast({
        title: "Failed to send warning",
        description: err instanceof ApiError ? err.message : "Try again.",
        variant: "error",
      });
    } finally {
      setSendingWarning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            <GraduationCap className="h-6 w-6 text-indigo-600 dark:text-indigo-400" />
            Teacher Supervision & Project Review
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Review project completion across every project you supervise, monitor student risk/overdue progress, and send direct warnings.
          </p>
        </div>

        <Link
          href="/projects"
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
        >
          Open My Projects
        </Link>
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
          message={error ?? "Unable to load teacher analytics."}
          onRetry={() => {
            setLoading(true);
            void loadAnalytics();
          }}
        />
      ) : data.projects.length === 0 ? (
        <EmptyState
          icon={GraduationCap}
          title="No supervised projects yet"
          description={
            data.isGlobalTeacher
              ? "As a global Teacher, join a project with the TEACHER or TEAM_LEAD role to review progress and warn students in that project."
              : "You need to hold the TEACHER or TEAM_LEAD project role in at least one project to supervise students."
          }
          action={
            <Link
              href="/projects"
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              Browse Projects
            </Link>
          }
        />
      ) : (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                <span>Supervised Projects</span>
                <FolderKanban className="h-4 w-4 text-indigo-500" />
              </div>
              <p className="mt-2 text-2xl font-semibold">
                {data.summary.supervisedProjects}
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                {data.summary.totalStudents} enrolled developers
              </p>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                <span>Overall Completion</span>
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
                <span>Overdue Tickets</span>
                <AlertTriangle className="h-4 w-4 text-red-500" />
              </div>
              <p className="mt-2 text-2xl font-semibold text-red-600 dark:text-red-400">
                {data.summary.overdueTickets}
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                {data.summary.inReviewTickets} pending review
              </p>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                <span>At-Risk Students</span>
                <ShieldAlert className="h-4 w-4 text-amber-500" />
              </div>
              <p className="mt-2 text-2xl font-semibold text-amber-600 dark:text-amber-400">
                {data.summary.atRiskStudents}
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                Overdue or high stalled load
              </p>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                <span>Warnings Issued</span>
                <Megaphone className="h-4 w-4 text-purple-500" />
              </div>
              <p className="mt-2 text-2xl font-semibold">
                {data.summary.warningsSent}
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                Audited student notices
              </p>
            </div>
          </div>

          {/* Dynamic Charts */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <ProjectProgressBarChart
                title="Supervised Projects Progress"
                subtitle="Click any project to inspect boards, tickets, and blockers"
                projects={projectBars}
              />
            </div>

            <div className="lg:col-span-6">
              <TrendAreaChart
                title="14-Day Ticket Momentum"
                subtitle="Tickets created vs completed across your supervised projects"
                data={trendData}
                primaryLabel="Created"
                secondaryLabel="Completed"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <DonutBreakdownChart
                title="Supervised Ticket Statuses"
                subtitle="Combined status distribution"
                segments={statusSegments}
                centerLabel="Tickets"
              />
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-7">
              <h3 className="mb-3 text-sm font-semibold text-[var(--text-primary)]">
                Project Health Cards ({data.projects.length})
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {data.projects.map((p) => (
                  <Link
                    key={p.id}
                    href={`/projects/${p.id}`}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-3.5 text-xs transition hover:border-indigo-500/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                        {p.projectKey}
                      </span>
                      <div className="flex items-center gap-1">
                        <ProjectRoleBadge role={p.myRole} />
                        <ProjectStatusBadge status={p.status} />
                      </div>
                    </div>
                    <p className="mt-1.5 font-semibold text-[var(--text-primary)]">
                      {p.name}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3 w-3" /> {p.developerCount} devs
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Layers className="h-3 w-3" /> {p.featureCompleted}/{p.featureTotal} features
                      </span>
                      {p.githubRepoFullName && (
                        <span className="inline-flex items-center gap-1">
                          <GitPullRequest className="h-3 w-3" /> {p.openPrs} open PRs
                        </span>
                      )}
                    </div>
                    {p.atRiskStudents > 0 && (
                      <p className="mt-2 text-[11px] font-medium text-red-600 dark:text-red-400">
                        {p.atRiskStudents} at-risk student(s) · {p.overdueTickets} overdue ticket(s)
                      </p>
                    )}
                  </Link>
                ))}
              </div>
            </div>
          </div>

          {/* Student Performance & Warning Table */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Student Progress & Risk Review ({filteredStudents.length})
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Identify overdue work or overloaded students and send an immediate tracked warning.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Search student..."
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1.5 pr-3 pl-8 text-xs focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <select
                  value={selectedProjectId}
                  onChange={(e) => setSelectedProjectId(e.target.value)}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
                >
                  <option value="ALL">All Projects</option>
                  {data.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.projectKey} · {p.name}
                    </option>
                  ))}
                </select>

                <select
                  value={riskFilter}
                  onChange={(e) =>
                    setRiskFilter(
                      e.target.value as
                        | "ALL"
                        | "At Risk"
                        | "Needs Attention"
                        | "On Track"
                    )
                  }
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
                >
                  <option value="ALL">All Risk Levels</option>
                  <option value="At Risk">At Risk</option>
                  <option value="Needs Attention">Needs Attention</option>
                  <option value="On Track">On Track</option>
                </select>
              </div>
            </div>

            {filteredStudents.length === 0 ? (
              <EmptyState
                icon={Users}
                title="No students match your filter"
                description="No DEVELOPER project members match the selected project or risk level."
              />
            ) : (
              <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold">Student</th>
                      <th className="px-3.5 py-2.5 font-semibold">Project</th>
                      <th className="px-3.5 py-2.5 font-semibold">Active</th>
                      <th className="px-3.5 py-2.5 font-semibold">Completed</th>
                      <th className="px-3.5 py-2.5 font-semibold">Overdue</th>
                      <th className="px-3.5 py-2.5 font-semibold">Warnings</th>
                      <th className="px-3.5 py-2.5 font-semibold">Status</th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {filteredStudents.map((s) => (
                      <tr
                        key={`${s.projectId}:${s.userId}`}
                        className="hover:bg-[var(--bg-subtle)]/40"
                      >
                        <td className="px-3.5 py-3">
                          <p className="font-medium text-[var(--text-primary)]">
                            {s.name || "Unnamed Student"}
                          </p>
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            {s.email}
                            {s.githubLogin ? ` · @${s.githubLogin}` : ""}
                          </p>
                        </td>
                        <td className="px-3.5 py-3">
                          <Link
                            href={`/projects/${s.projectId}`}
                            className="font-mono text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                          >
                            {s.projectKey}
                          </Link>
                          <p className="text-[11px] text-[var(--text-muted)]">
                            {s.projectName}
                          </p>
                        </td>
                        <td className="px-3.5 py-3 font-mono">{s.activeCount}</td>
                        <td className="px-3.5 py-3 font-mono text-emerald-600 dark:text-emerald-400">
                          {s.completedCount}
                        </td>
                        <td className="px-3.5 py-3">
                          {s.overdueCount > 0 ? (
                            <div>
                              <span className="font-mono font-semibold text-red-600 dark:text-red-400">
                                {s.overdueCount}
                              </span>
                              <p className="text-[10px] text-red-600/80 dark:text-red-400/80">
                                {s.overdueTickets.map((t) => t.key).join(", ")}
                              </p>
                            </div>
                          ) : (
                            <span className="text-[var(--text-muted)]">0</span>
                          )}
                        </td>
                        <td className="px-3.5 py-3 font-mono">
                          {s.warningsCount}
                        </td>
                        <td className="px-3.5 py-3">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              s.riskLevel === "At Risk"
                                ? "bg-red-500/10 text-red-600 dark:text-red-400"
                                : s.riskLevel === "Needs Attention"
                                  ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                                  : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                            }`}
                          >
                            {s.riskLevel}
                          </span>
                        </td>
                        <td className="px-3.5 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => openWarnModal(s)}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
                          >
                            <Megaphone className="h-3 w-3" />
                            Warn Student
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Recent Warnings Audit Log */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <Megaphone className="h-4 w-4 text-amber-500" />
              Recent Warnings Sent ({data.recentWarnings.length})
            </h2>
            {data.recentWarnings.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                No warnings have been sent in your supervised projects yet.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)] text-xs">
                {data.recentWarnings.map((w) => (
                  <div
                    key={w.id}
                    className="flex flex-wrap items-start justify-between gap-2 py-2.5"
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            w.severity === "URGENT"
                              ? "bg-red-500/10 text-red-600 dark:text-red-400"
                              : w.severity === "NOTICE"
                                ? "bg-blue-500/10 text-blue-600 dark:text-blue-400"
                                : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                          }`}
                        >
                          {w.severity}
                        </span>
                        <span className="font-semibold text-[var(--text-primary)]">
                          {w.targetUserName}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--text-muted)]">
                          {w.projectKey}
                          {w.ticketKey ? ` · ${w.ticketKey}` : ""}
                        </span>
                      </div>
                      <p className="text-[var(--text-secondary)]">{w.message}</p>
                    </div>
                    <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
                      by {w.teacherName} ·{" "}
                      {new Date(w.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* Warn Student Modal */}
      <Modal
        open={Boolean(warnTarget)}
        onClose={() => !sendingWarning && setWarnTarget(null)}
        title={
          warnTarget
            ? `Send Warning to ${warnTarget.name || warnTarget.email}`
            : "Warn Student"
        }
        description={
          warnTarget
            ? `Project: ${warnTarget.projectKey} · ${warnTarget.projectName}. The student will receive an immediate notification and the warning will be recorded in project activity.`
            : undefined
        }
      >
        {warnTarget && (
          <form onSubmit={handleSendWarning} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                  Severity
                </label>
                <select
                  value={warnSeverity}
                  onChange={(e) =>
                    setWarnSeverity(
                      e.target.value as "NOTICE" | "WARNING" | "URGENT"
                    )
                  }
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)]"
                >
                  <option value="NOTICE">Notice (Friendly Check-in)</option>
                  <option value="WARNING">Warning (Action Needed)</option>
                  <option value="URGENT">Urgent (Overdue / Escalation)</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                  Related Ticket (Optional)
                </label>
                <select
                  value={warnTicketId}
                  onChange={(e) => setWarnTicketId(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)]"
                >
                  <option value="">General project warning</option>
                  {warnTarget.openTickets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.key} · {t.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                Warning Message *
              </label>
              <textarea
                rows={4}
                required
                value={warnMessage}
                onChange={(e) => setWarnMessage(e.target.value)}
                placeholder="Explain what needs attention (overdue ticket, missing update, blocker)..."
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={sendingWarning}
                onClick={() => setWarnTarget(null)}
                className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-2 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={sendingWarning}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
              >
                {sendingWarning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                Send Warning
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
