"use client";

import React from "react";
import { Gauge } from "lucide-react";

type WorkloadCandidate = {
  userId: string;
  name: string | null;
  email: string | null;
  activeTicketCount: number;
  workloadLevel?: "LOW" | "MEDIUM" | "HIGH";
};

const LEVEL_STYLES: Record<string, string> = {
  LOW: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
  MEDIUM:
    "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300",
  HIGH: "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300",
};

export function WorkloadCard({ data }: { data: Record<string, unknown> }) {
  const developers = Array.isArray(data.developers)
    ? (data.developers as WorkloadCandidate[])
    : [];

  if (developers.length === 0) return null;

  const leastBusy = data.leastBusy as WorkloadCandidate | null | undefined;

  return (
    <div className="mt-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs">
      <div className="mb-2 flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
          <Gauge className="h-3.5 w-3.5 text-indigo-500" />
          Developer Workload
        </span>
        {leastBusy && (
          <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
            Recommended: {leastBusy.name || leastBusy.email} (
            {leastBusy.activeTicketCount})
          </span>
        )}
      </div>

      <div className="space-y-1.5">
        {developers.map((dev) => {
          const level =
            dev.workloadLevel ??
            (dev.activeTicketCount <= 2
              ? "LOW"
              : dev.activeTicketCount <= 4
                ? "MEDIUM"
                : "HIGH");

          return (
            <div
              key={dev.userId}
              className="flex items-center justify-between gap-2 rounded-lg bg-[var(--bg-subtle)]/60 px-2.5 py-1.5"
            >
              <span className="truncate font-medium text-[var(--text-primary)]">
                {dev.name || dev.email || dev.userId}
              </span>
              <div className="flex shrink-0 items-center gap-2">
                <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                  {dev.activeTicketCount} active
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                    LEVEL_STYLES[level] ?? LEVEL_STYLES.LOW
                  }`}
                >
                  {level}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
