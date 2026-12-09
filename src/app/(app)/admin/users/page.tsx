"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowUpDown, CheckCircle2, Search, Users, XCircle } from "lucide-react";
import { AdminGuard } from "@/components/admin/AdminGuard";
import { useToast } from "@/components/providers/ToastProvider";
import { GlobalRoleBadge } from "@/components/ui/Badge";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { TableSkeleton } from "@/components/ui/Skeleton";
import {
  adminApi,
  GLOBAL_ROLES,
  type AdminUser,
  type GlobalRole,
} from "@/lib/api";
import { ApiError } from "@/lib/api-client";

const PAGE_SIZE = 10;

export default function AdminUsersPage() {
  const { toast } = useToast();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<GlobalRole | "ALL">("ALL");
  const [verifiedFilter, setVerifiedFilter] = useState<
    "ALL" | "VERIFIED" | "UNVERIFIED"
  >("ALL");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [page, setPage] = useState(1);

  const [pendingChange, setPendingChange] = useState<{
    user: AdminUser;
    newRole: GlobalRole;
  } | null>(null);
  const [updatingRole, setUpdatingRole] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.listUsers();
      setUsers(res.users);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to fetch users."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadUsers();
    });
    return () => {
      active = false;
    };
  }, [loadUsers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = users.filter((u) => {
      if (roleFilter !== "ALL" && u.globalRole !== roleFilter) return false;
      if (verifiedFilter === "VERIFIED" && !u.emailVerified) return false;
      if (verifiedFilter === "UNVERIFIED" && u.emailVerified) return false;
      if (
        q &&
        !(u.name ?? "").toLowerCase().includes(q) &&
        !(u.email ?? "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      const diff =
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      return sortOrder === "asc" ? diff : -diff;
    });
  }, [users, search, roleFilter, verifiedFilter, sortOrder]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedUsers = filtered.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  const confirmRoleUpdate = async () => {
    if (!pendingChange) return;
    setUpdatingRole(true);
    try {
      await adminApi.updateGlobalRole(
        pendingChange.user.id,
        pendingChange.newRole
      );
      toast({
        title: "Global role updated",
        description: `${pendingChange.user.email} is now ${pendingChange.newRole}`,
        variant: "success",
      });
      setPendingChange(null);
      await loadUsers();
    } catch (err) {
      toast({
        title: "Role update failed",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    } finally {
      setUpdatingRole(false);
    }
  };

  return (
    <AdminGuard>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            User Management
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Inspect registered accounts and manage platform-wide global roles.
          </p>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex min-w-[220px] flex-1 items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5">
            <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by name or email..."
              className="w-full bg-transparent text-xs focus:outline-none"
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value as GlobalRole | "ALL");
              setPage(1);
            }}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs"
          >
            <option value="ALL">All Global Roles</option>
            {GLOBAL_ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          <select
            value={verifiedFilter}
            onChange={(e) => {
              setVerifiedFilter(
                e.target.value as "ALL" | "VERIFIED" | "UNVERIFIED"
              );
              setPage(1);
            }}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs"
          >
            <option value="ALL">All Verification</option>
            <option value="VERIFIED">Verified</option>
            <option value="UNVERIFIED">Unverified</option>
          </select>

          <button
            type="button"
            onClick={() =>
              setSortOrder((prev) => (prev === "desc" ? "asc" : "desc"))
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-subtle)]"
          >
            <ArrowUpDown className="h-3.5 w-3.5" />
            Registered: {sortOrder === "desc" ? "Newest" : "Oldest"}
          </button>
        </div>

        {loading ? (
          <TableSkeleton rows={8} />
        ) : error ? (
          <ErrorState message={error} onRetry={loadUsers} />
        ) : pagedUsers.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No users match your filters"
            description="Try adjusting your search query or global role filter."
          />
        ) : (
          <div className="space-y-4">
            <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Name</th>
                    <th className="px-4 py-3 font-semibold">Email</th>
                    <th className="px-4 py-3 font-semibold">Global Role</th>
                    <th className="px-4 py-3 font-semibold">Email Verified</th>
                    <th className="px-4 py-3 font-semibold">Registered</th>
                    <th className="px-4 py-3 font-semibold">Memberships</th>
                    <th className="px-4 py-3 text-right font-semibold">
                      Change Global Role
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {pagedUsers.map((u) => (
                    <tr key={u.id}>
                      <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                        {u.name || "Unnamed User"}
                      </td>
                      <td className="px-4 py-3 text-[var(--text-secondary)]">
                        {u.email}
                      </td>
                      <td className="px-4 py-3">
                        <GlobalRoleBadge role={u.globalRole} />
                      </td>
                      <td className="px-4 py-3">
                        {u.emailVerified ? (
                          <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Verified
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                            <XCircle className="h-3.5 w-3.5" />
                            Unverified
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[var(--text-muted)]">
                        {new Date(u.createdAt).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3 text-[var(--text-secondary)]">
                        {u.memberships.length}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <select
                          aria-label={`Global role for ${u.email ?? u.id}`}
                          value={u.globalRole}
                          onChange={(e) => {
                            const nextRole = e.target.value as GlobalRole;
                            if (nextRole !== u.globalRole) {
                              setPendingChange({ user: u, newRole: nextRole });
                            }
                          }}
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs"
                        >
                          {GLOBAL_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>
                  Showing {(currentPage - 1) * PAGE_SIZE + 1}–
                  {Math.min(currentPage * PAGE_SIZE, filtered.length)} of{" "}
                  {filtered.length}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => setPage((p) => p - 1)}
                    className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 disabled:opacity-50"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={currentPage >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <ConfirmDialog
          open={Boolean(pendingChange)}
          onClose={() => setPendingChange(null)}
          onConfirm={confirmRoleUpdate}
          title="Confirm Global Role Update"
          description={`Change global role for ${pendingChange?.user.email ?? "this user"}?`}
          confirmLabel="Confirm role change"
          loading={updatingRole}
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
