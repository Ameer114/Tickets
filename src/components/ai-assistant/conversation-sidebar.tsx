"use client";

import React from "react";
import { MessageSquare, Plus, Trash2, X } from "lucide-react";
import type { AiConversationSummary } from "@/lib/api/ai.api";

export function ConversationSidebar({
  conversations,
  activeId,
  loading,
  openMobile,
  onCloseMobile,
  onSelect,
  onNew,
  onDelete,
}: {
  conversations: AiConversationSummary[];
  activeId: string | null;
  loading: boolean;
  openMobile: boolean;
  onCloseMobile: () => void;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
}) {
  return (
    <aside
      className={`${
        openMobile
          ? "fixed inset-y-0 left-0 z-30 flex w-64 shadow-2xl md:static md:shadow-none"
          : "hidden md:flex md:w-60"
      } shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-2.5">
        <button
          type="button"
          onClick={() => {
            onNew();
            onCloseMobile();
          }}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700"
        >
          <Plus className="h-3.5 w-3.5" />
          New Chat
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] md:hidden"
          aria-label="Close history"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {loading && conversations.length === 0 ? (
          <p className="px-2 py-4 text-center text-xs text-[var(--text-muted)]">
            Loading history...
          </p>
        ) : conversations.length === 0 ? (
          <p className="px-2 py-4 text-center text-xs text-[var(--text-muted)]">
            No conversations yet.
          </p>
        ) : (
          conversations.map((c) => {
            const active = c.id === activeId;
            return (
              <div
                key={c.id}
                className={`group flex items-center justify-between gap-1 rounded-lg px-2.5 py-2 text-xs transition ${
                  active
                    ? "bg-[var(--bg-surface)] font-semibold text-[var(--text-primary)] shadow-sm"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]/70"
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelect(c.id);
                    onCloseMobile();
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <MessageSquare className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                  <span className="truncate">{c.title}</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete(c.id);
                  }}
                  className="rounded p-1 text-[var(--text-muted)] opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100 dark:hover:bg-rose-950/30"
                  aria-label="Delete conversation"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
