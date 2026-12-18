"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  FolderGit2,
  FolderKanban,
  Search,
  Users,
} from "lucide-react";
import { AdminGuard } from "@/components/admin/AdminGuard";
import { ProjectStatusBadge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { TableSkeleton } from "@/components/ui/Skeleton";
import { analyticsApi, type AdminProjectProgressItem } from "@/lib/api";
import { ApiError } from "@/lib/api-client";

export default function AdminProjectsPage() {
  const [projects, setProjects] = useState<AdminProjectProgressItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const loadProjects = useCallback(async () => {
    setError(null);
    try {
      const res = await analyticsApi.getAdminAnalytics();
      setProjects(res.projectProgress);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to load platform project analytics."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadProjects();
    });
    return () => {
      active = false;
    };
  }, [loadProjects]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.projectKey.toLowerCase().includes(q) ||
        p.creatorName.toLowerCase().includes(q)
    );
  }, [projects, search]);

  return (
    <AdminGuard>
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              Platform Projects & Progress
            </h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Complete platform-wide visibility into project completion, team size, GitHub repo provisioning, and overdue risk.
            </p>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search key, name, owner..."
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2 pr-3 pl-9 text-xs text-[var(--text-primary)] focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        {loading ? (
          <TableSkeleton rows={6} />
        ) : error ? (
          <ErrorState
            message={error}
            onRetry={() => {
              setLoading(true);
              void loadProjects();
            }}
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={FolderKanban}
            title="No projects found"
            description="No projects match your current filter."
          />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Project</th>
                  <th className="px-4 py-3 font-semibold">Creator</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Members</th>
                  <th className="px-4 py-3 font-semibold">GitHub</th>
                  <th className="px-4 py-3 font-semibold">Overdue</th>
                  <th className="px-4 py-3 font-semibold">Completion</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-[var(--bg-subtle)]/40">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                          {p.projectKey}
                        </span>
                        <span className="font-semibold text-[var(--text-primary)]">
                          {p.name}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-[var(--text-secondary)]">
                      {p.creatorName}
                    </td>
                    <td className="px-4 py-3">
                      <ProjectStatusBadge status={p.status} />
                    </td>
                    <td className="px-4 py-3 text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                        {p.memberCount}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {!p.githubSyncEnabled ? (
                        <span className="text-[11px] text-[var(--text-muted)]">
                          Sync off
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--text-primary)]">
                          <FolderGit2 className="h-3.5 w-3.5 text-indigo-500" />
                          {p.githubRepoFullName || p.githubRepoStatus || "Pending"}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {p.overdueTickets > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-500/10 px-2 py-0.5 text-[11px] font-semibold text-red-600 dark:text-red-400">
                          <AlertTriangle className="h-3 w-3" />
                          {p.overdueTickets}
                        </span>
                      ) : (
                        <span className="text-[var(--text-muted)]">0</span>
                      )}
                    </td>
                    <td className="min-w-[160px] px-4 py-3">
                      <div className="space-y-1">
                        <div className="flex justify-between font-mono text-[11px]">
                          <span>
                            {p.doneTickets}/{p.totalTickets}
                          </span>
                          <span className="font-semibold text-[var(--text-primary)]">
                            {p.completionRate}%
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                          <div
                            className="h-full rounded-full bg-emerald-500"
                            style={{ width: `${p.completionRate}%` }}
                          />
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AdminGuard>
  );
}
