"use client";

import React, { useEffect, useRef } from "react";
import {
  AlertCircle,
  Bot,
  PanelLeft,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import type {
  AiApprovalRecord,
  AiMessageRecord,
  AiToolCard,
} from "@/lib/api/ai.api";
import { ChatInput } from "./chat-input";
import { ChatMessage } from "./chat-message";
import { ToolStatusBar } from "./tool-status";

const STARTER_PROMPTS = [
  "Show me all my projects",
  "Show me my active tickets",
  "Which tasks are available to claim?",
  "Who has the least developer workload?",
  "Do I have any unread notifications?",
];

export function ChatWindow({
  title,
  messages,
  approvals,
  streaming,
  streamBuffer,
  streamCards,
  statusText,
  toolStatuses,
  loadingMessages,
  approvalBusy,
  error,
  onOpenHistory,
  onClosePanel,
  onSend,
  onStop,
  onRetryLast,
  onConfirmApproval,
  onCancelApproval,
}: {
  title: string;
  messages: AiMessageRecord[];
  approvals: AiApprovalRecord[];
  streaming: boolean;
  streamBuffer: string;
  streamCards: AiToolCard[];
  statusText: string | null;
  toolStatuses: Array<{ toolName: string; status: "running" | "done" }>;
  loadingMessages: boolean;
  approvalBusy: boolean;
  error: string | null;
  onOpenHistory: () => void;
  onClosePanel: () => void;
  onSend: (text: string) => void;
  onStop: () => void;
  onRetryLast: () => void;
  onConfirmApproval: (approvalId: string) => void;
  onCancelApproval: (approvalId: string) => void;
}) {
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, streamBuffer, toolStatuses.length, statusText]);

  const hasUserMessages = messages.some((m) => m.role === "USER");

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-[var(--bg-canvas)]">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenHistory}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] md:hidden"
            aria-label="Toggle conversations"
          >
            <PanelLeft className="h-4 w-4" />
          </button>
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
              {title || "AI Workspace Assistant"}
            </p>
            <p className="text-[10px] text-[var(--text-muted)]">
              Authorized Workspace Copilot · Groq + LangGraph
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClosePanel}
          className="rounded-lg p-1.5 text-[var(--text-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          aria-label="Close assistant"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Message List */}
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {loadingMessages ? (
          <div className="space-y-3 py-8 text-center text-xs text-[var(--text-muted)]">
            Loading conversation...
          </div>
        ) : messages.length === 0 && !streaming ? (
          <div className="mx-auto flex max-w-md flex-col items-center py-8 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-400">
              <Bot className="h-6 w-6" />
            </div>
            <h3 className="mt-3 text-sm font-semibold text-[var(--text-primary)]">
              How can I help with your workspace today?
            </h3>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Ask about your projects, tickets, developer workload, GitHub
              branches/PRs, or propose actions with confirmation.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => onSend(prompt)}
                  className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-secondary)] transition hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-400"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg, idx) => (
            <ChatMessage
              key={msg.id}
              message={msg}
              liveApprovals={approvals}
              approvalBusy={approvalBusy}
              onConfirmApproval={onConfirmApproval}
              onCancelApproval={onCancelApproval}
              onRetry={
                msg.role === "ASSISTANT" &&
                idx === messages.length - 1 &&
                hasUserMessages &&
                !streaming
                  ? onRetryLast
                  : undefined
              }
            />
          ))
        )}

        {streaming && (
          <div className="flex justify-start gap-2.5">
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <Bot className="h-4 w-4" />
            </div>
            <div className="max-w-[85%] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-3.5 py-2.5 text-[13px] text-[var(--text-primary)]">
              <ToolStatusBar tools={toolStatuses} statusText={statusText} />
              {streamBuffer && (
                <p className="whitespace-pre-wrap leading-relaxed">
                  {streamBuffer}
                </p>
              )}
              {streamCards.length > 0 && (
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  Prepared {streamCards.length} structured result card(s)...
                </p>
              )}
            </div>
          </div>
        )}

        {error && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-300/70 bg-rose-50/70 px-3 py-2 text-xs text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/30 dark:text-rose-300">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span className="truncate">{error}</span>
            </div>
            {hasUserMessages && !streaming && (
              <button
                type="button"
                onClick={onRetryLast}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-rose-700"
              >
                <RotateCcw className="h-3 w-3" />
                Retry
              </button>
            )}
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <ChatInput
        disabled={loadingMessages || approvalBusy}
        streaming={streaming}
        onSend={onSend}
        onStop={onStop}
      />
    </div>
  );
}
