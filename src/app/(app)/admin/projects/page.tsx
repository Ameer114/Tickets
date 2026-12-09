"use client";

import React, { useCallback, useEffect, useState } from "react";
import { FolderKanban, Info } from "lucide-react";
import { AdminGuard } from "@/components/admin/AdminGuard";
import { ProjectRoleBadge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { TableSkeleton } from "@/components/ui/Skeleton";
import { adminApi, type ProjectRole } from "@/lib/api";
import { ApiError } from "@/lib/api-client";

type ObservedProject = {
  id: string;
  name: string;
  projectKey: string;
  members: Array<{
    userId: string;
    name: string | null;
    email: string | null;
    role: ProjectRole;
  }>;
};

export default function AdminProjectsPage() {
  const [projects, setProjects] = useState<ObservedProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadObservedProjects = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.listUsers();
      const map = new Map<string, ObservedProject>();

      res.users.forEach((u) => {
        u.memberships.forEach((m) => {
          const existing = map.get(m.project.id) ?? {
            id: m.project.id,
            name: m.project.name,
            projectKey: m.project.projectKey,
            members: [],
          };
          existing.members.push({
            userId: u.id,
            name: u.name,
            email: u.email,
            role: m.role,
          });
          map.set(m.project.id, existing);
        });
      });

      setProjects(Array.from(map.values()));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to load project administration data."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadObservedProjects();
    });
    return () => {
      active = false;
    };
  }, [loadObservedProjects]);

  return (
    <AdminGuard>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Project Administration
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Projects and member rosters derived from registered user
            memberships.
          </p>
        </div>

        <div className="flex items-start gap-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 text-xs text-[var(--text-secondary)] dark:border-indigo-900/60 dark:bg-indigo-950/20">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
          <p>
            A dedicated platform-wide project administration API (
            <span className="font-mono">GET /api/admin/projects</span> or status
            override) is not yet implemented on the backend. This read-only view
            accurately aggregates project memberships returned by{" "}
            <span className="font-mono">GET /api/admin/users</span> without
            fabricating actions.
          </p>
        </div>

        {loading ? (
          <TableSkeleton rows={5} />
        ) : error ? (
          <ErrorState message={error} onRetry={loadObservedProjects} />
        ) : projects.length === 0 ? (
          <EmptyState
            icon={FolderKanban}
            title="No project memberships found"
            description="Projects with at least one member will appear here."
          />
        ) : (
          <div className="space-y-3">
            {projects.map((p) => (
              <div
                key={p.id}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="rounded bg-indigo-50 px-2 py-0.5 font-mono text-xs font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                      {p.projectKey}
                    </span>
                    <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                      {p.name}
                    </h2>
                  </div>
                  <span className="text-xs text-[var(--text-muted)]">
                    {p.members.length} members
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap gap-2">
                  {p.members.map((m) => (
                    <div
                      key={m.userId}
                      className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-xs"
                    >
                      <span className="font-medium text-[var(--text-primary)]">
                        {m.name || m.email}
                      </span>
                      <ProjectRoleBadge role={m.role} />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AdminGuard>
  );
}
