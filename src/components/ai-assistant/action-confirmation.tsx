"use client";

import React from "react";
import {
  AlertTriangle,
  Check,
  Clock,
  Loader2,
  ShieldCheck,
  X,
} from "lucide-react";
import type { AiApprovalRecord } from "@/lib/api/ai.api";

export function ActionConfirmationCard({
  approval,
  busy,
  onConfirm,
  onCancel,
}: {
  approval: AiApprovalRecord;
  busy: boolean;
  onConfirm: (approvalId: string) => void;
  onCancel: (approvalId: string) => void;
}) {
  const approvalId = approval.approvalId || approval.id || "";
  const isPending = approval.status === "PENDING";

  return (
    <div className="mt-2.5 rounded-xl border border-amber-300/70 bg-amber-50/70 p-3 text-xs dark:border-amber-700/60 dark:bg-amber-950/25">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div>
            <p className="font-semibold text-[var(--text-primary)]">
              Confirmation Required: {approval.actionLabel}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
              {approval.targetSummary}
            </p>
          </div>
        </div>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
            approval.status === "EXECUTED"
              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
              : approval.status === "CANCELLED"
                ? "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                : approval.status === "FAILED" || approval.status === "EXPIRED"
                  ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                  : "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300"
          }`}
        >
          {approval.status}
        </span>
      </div>

      {approval.errorMessage && (
        <div className="mt-2 flex items-center gap-1.5 text-[11px] text-rose-600 dark:text-rose-400">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{approval.errorMessage}</span>
        </div>
      )}

      {isPending && approvalId && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-amber-200/70 pt-2.5 dark:border-amber-800/50">
          <span className="inline-flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
            <Clock className="h-3 w-3" />
            Expires {new Date(approval.expiresAt).toLocaleTimeString()}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => onCancel(approvalId)}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-subtle)] disabled:opacity-50"
            >
              <X className="h-3.5 w-3.5" />
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onConfirm(approvalId)}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              Confirm Action
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
