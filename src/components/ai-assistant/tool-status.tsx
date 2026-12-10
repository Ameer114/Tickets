"use client";

import React from "react";
import { CheckCircle2, Loader2 } from "lucide-react";

export function ToolStatusBar({
  tools,
  statusText,
}: {
  tools: Array<{ toolName: string; status: "running" | "done" }>;
  statusText?: string | null;
}) {
  if (!statusText && tools.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5 py-1 text-[11px] text-[var(--text-secondary)]">
      {statusText && (
        <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-0.5">
          <Loader2 className="h-3 w-3 animate-spin text-indigo-500" />
          {statusText}
        </span>
      )}
      {tools.map((t, idx) => (
        <span
          key={`${t.toolName}-${idx}`}
          className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 font-mono text-[10px]"
        >
          {t.status === "running" ? (
            <Loader2 className="h-3 w-3 animate-spin text-indigo-500" />
          ) : (
            <CheckCircle2 className="h-3 w-3 text-emerald-500" />
          )}
          {t.toolName.replaceAll("_", " ")}
        </span>
      ))}
    </div>
  );
}
