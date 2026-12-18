"use client";

import React from "react";
import { Sparkles } from "lucide-react";
import { useAssistant } from "./assistant-provider";

export function AssistantTrigger() {
  const { isOpen, toggleAssistant, approvals } = useAssistant();
  const pendingCount = approvals.filter((a) => a.status === "PENDING").length;

  return (
    <button
      type="button"
      onClick={toggleAssistant}
      aria-label="Open AI Assistant"
      className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-3 text-xs font-semibold text-white shadow-lg shadow-indigo-600/30 transition hover:scale-[1.02] hover:bg-indigo-700 active:scale-[0.98]"
    >
      <Sparkles className="h-4 w-4" />
      <span className="hidden sm:inline">
        {isOpen ? "Hide AI Assistant" : "AI Assistant"}
      </span>
      {pendingCount > 0 && (
        <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] font-bold text-slate-950">
          {pendingCount}
        </span>
      )}
    </button>
  );
}
