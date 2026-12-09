"use client";

import React from "react";
import { FileClock, Info } from "lucide-react";
import { AdminGuard } from "@/components/admin/AdminGuard";
import { EmptyState } from "@/components/ui/EmptyState";

export default function AdminAuditLogsPage() {
  return (
    <AdminGuard>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Admin Audit Logs
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Track global role changes recorded in{" "}
            <span className="font-mono">AdminAuditLog</span>.
          </p>
        </div>

        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/50 p-4 text-xs text-[var(--text-secondary)] dark:border-amber-900/60 dark:bg-amber-950/20">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div>
            <p className="font-semibold text-[var(--text-primary)]">
              Backend Read Integration Pending
            </p>
            <p className="mt-0.5">
              While <span className="font-mono">PATCH /api/admin/users/[userId]/role</span>{" "}
              creates <span className="font-mono">AdminAuditLog</span> entries
              in PostgreSQL, no{" "}
              <span className="font-mono">GET /api/admin/audit-logs</span> route
              exists yet in <span className="font-mono">src/app/api/admin/</span>.
              Per strict frontend-only rules, the database is not queried
              directly from the client.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
              <tr>
                <th className="px-4 py-3 font-semibold">Administrator</th>
                <th className="px-4 py-3 font-semibold">Target User</th>
                <th className="px-4 py-3 font-semibold">Action</th>
                <th className="px-4 py-3 font-semibold">Previous Role</th>
                <th className="px-4 py-3 font-semibold">New Role</th>
                <th className="px-4 py-3 font-semibold">Timestamp</th>
              </tr>
            </thead>
          </table>
          <div className="p-6">
            <EmptyState
              icon={FileClock}
              title="Audit log feed awaiting GET endpoint"
              description="Add GET /api/admin/audit-logs on the backend returning AdminAuditLog records with actor and targetUser relations to populate this table."
            />
          </div>
        </div>
      </div>
    </AdminGuard>
  );
}
