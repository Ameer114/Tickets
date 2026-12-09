"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { GraduationCap, Search } from "lucide-react";
import { AdminGuard } from "@/components/admin/AdminGuard";
import { useToast } from "@/components/providers/ToastProvider";
import { GlobalRoleBadge, ProjectRoleBadge } from "@/components/ui/Badge";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { CardGridSkeleton } from "@/components/ui/Skeleton";
import {
  adminApi,
  GLOBAL_ROLES,
  type AdminUser,
  type GlobalRole,
} from "@/lib/api";
import { ApiError } from "@/lib/api-client";

export default function AdminTeachersPage() {
  const { toast } = useToast();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const [pendingChange, setPendingChange] = useState<{
    user: AdminUser;
    newRole: GlobalRole;
  } | null>(null);
  const [updating, setUpdating] = useState(false);

  const loadTeachers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.listUsers();
      setUsers(res.users);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load teachers."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadTeachers();
    });
    return () => {
      active = false;
    };
  }, [loadTeachers]);

  const teachers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users
      .filter((u) => u.globalRole === "TEACHER")
      .filter(
        (u) =>
          !q ||
          (u.name ?? "").toLowerCase().includes(q) ||
          (u.email ?? "").toLowerCase().includes(q)
      );
  }, [users, search]);

  const handleConfirm = async () => {
    if (!pendingChange) return;
    setUpdating(true);
    try {
      await adminApi.updateGlobalRole(
        pendingChange.user.id,
        pendingChange.newRole
      );
      toast({ title: "Teacher global role updated", variant: "success" });
      setPendingChange(null);
      await loadTeachers();
    } catch (err) {
      toast({
        title: "Failed to update role",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    } finally {
      setUpdating(false);
    }
  };

  return (
    <AdminGuard>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              Teachers
            </h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Users holding the <span className="font-mono">TEACHER</span>{" "}
              global role and their project memberships.
            </p>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5">
            <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search teachers..."
              className="bg-transparent text-xs focus:outline-none"
            />
          </div>
        </div>

        {loading ? (
          <CardGridSkeleton count={6} />
        ) : error ? (
          <ErrorState message={error} onRetry={loadTeachers} />
        ) : teachers.length === 0 ? (
          <EmptyState
            icon={GraduationCap}
            title="No global Teachers found"
            description="Promote a user to TEACHER from the User Management page."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {teachers.map((t) => (
              <div
                key={t.id}
                className="flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                        {t.name || "Unnamed Teacher"}
                      </h3>
                      <p className="text-xs text-[var(--text-secondary)]">
                        {t.email}
                      </p>
                    </div>
                    <GlobalRoleBadge role={t.globalRole} />
                  </div>

                  <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                    Registered {new Date(t.createdAt).toLocaleDateString()}
                  </p>

                  <div className="mt-4 space-y-1.5 border-t border-[var(--border-subtle)] pt-3">
                    <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
                      Project Memberships ({t.memberships.length})
                    </p>
                    {t.memberships.length === 0 ? (
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Not assigned to any project.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {t.memberships.map((m) => (
                          <div
                            key={m.project.id}
                            className="flex items-center justify-between rounded bg-[var(--bg-subtle)] px-2 py-1 text-[11px]"
                          >
                            <span className="truncate font-medium">
                              {m.project.projectKey} · {m.project.name}
                            </span>
                            <ProjectRoleBadge role={m.role} />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
                  <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                    Manage Global Role
                  </label>
                  <select
                    value={t.globalRole}
                    onChange={(e) => {
                      const next = e.target.value as GlobalRole;
                      if (next !== t.globalRole) {
                        setPendingChange({ user: t, newRole: next });
                      }
                    }}
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
                  >
                    {GLOBAL_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ))}
          </div>
        )}

        <ConfirmDialog
          open={Boolean(pendingChange)}
          onClose={() => setPendingChange(null)}
          onConfirm={handleConfirm}
          title="Update Teacher Global Role?"
          description={`Change global role for ${pendingChange?.user.email ?? ""}?`}
          confirmLabel="Update role"
          loading={updating}
        >
          {pendingChange && (
            <div className="flex items-center gap-2 pt-1 text-xs">
              <GlobalRoleBadge role={pendingChange.user.globalRole} />
              <span>→</span>
              <GlobalRoleBadge role={pendingChange.newRole} />
            </div>
          )}
        </ConfirmDialog>
      </div>
    </AdminGuard>
  );
}
