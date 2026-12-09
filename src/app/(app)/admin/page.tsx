"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  FileClock,
  FolderKanban,
  GraduationCap,
  Shield,
  Users,
} from "lucide-react";
import { AdminGuard } from "@/components/admin/AdminGuard";
import { GlobalRoleBadge } from "@/components/ui/Badge";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton, TableSkeleton } from "@/components/ui/Skeleton";
import { adminApi, type AdminUser } from "@/lib/api";
import { ApiError } from "@/lib/api-client";

export default function AdminOverviewPage() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAdminOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.listUsers();
      setUsers(res.users);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load admin overview."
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

  const stats = useMemo(() => {
    const teachers = users.filter((u) => u.globalRole === "TEACHER").length;
    const admins = users.filter((u) => u.globalRole === "PLATFORM_ADMIN").length;
    const uniqueProjectIds = new Set<string>();
    users.forEach((u) =>
      u.memberships.forEach((m) => uniqueProjectIds.add(m.project.id))
    );
    return {
      totalUsers: users.length,
      totalTeachers: teachers,
      totalAdmins: admins,
      observedProjects: uniqueProjectIds.size,
    };
  }, [users]);

  const recentRegistrations = useMemo(
    () =>
      [...users]
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        )
        .slice(0, 6),
    [users]
  );

  return (
    <AdminGuard>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              Platform Administration
            </h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Monitor registered users, global roles, teachers, and platform
              governance.
            </p>
          </div>
          <Link
            href="/admin/users"
            className="rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Manage Users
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
        ) : error ? (
          <ErrorState message={error} onRetry={loadAdminOverview} />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
                <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                  <span>Total Users</span>
                  <Users className="h-4 w-4 text-indigo-500" />
                </div>
                <p className="mt-2 text-2xl font-semibold">{stats.totalUsers}</p>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
                <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                  <span>Total Teachers</span>
                  <GraduationCap className="h-4 w-4 text-blue-500" />
                </div>
                <p className="mt-2 text-2xl font-semibold">
                  {stats.totalTeachers}
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
                <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                  <span>Platform Admins</span>
                  <Shield className="h-4 w-4 text-red-500" />
                </div>
                <p className="mt-2 text-2xl font-semibold">
                  {stats.totalAdmins}
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
                <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                  <span>Active Projects (via memberships)</span>
                  <FolderKanban className="h-4 w-4 text-emerald-500" />
                </div>
                <p className="mt-2 text-2xl font-semibold">
                  {stats.observedProjects}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-7">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-sm font-semibold">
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
                  {recentRegistrations.map((u) => (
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

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-5">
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
                <div className="rounded-lg border border-dashed border-[var(--border-subtle)] p-4 text-xs text-[var(--text-secondary)]">
                  Role changes via{" "}
                  <span className="font-mono">
                    PATCH /api/admin/users/[userId]/role
                  </span>{" "}
                  are persisted to <span className="font-mono">AdminAuditLog</span>
                  , but a read endpoint (<span className="font-mono">GET /api/admin/audit-logs</span>) is
                  not yet implemented on the backend.
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </AdminGuard>
  );
}
