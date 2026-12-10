"use client";

import React, { useState } from "react";
import { Bot, Check, Copy, RotateCcw, User } from "lucide-react";
import type {
  AiApprovalRecord,
  AiMessageRecord,
  AiToolCard,
} from "@/lib/api/ai.api";
import { ActionConfirmationCard } from "./action-confirmation";
import { GitHubResultCard } from "./github-result-card";
import { ProjectResultCard } from "./project-result-card";
import { TicketResultCard } from "./ticket-result-card";
import { WorkloadCard } from "./workload-card";

function renderFormattedText(content: string) {
  const lines = content.split("\n");
  return lines.map((line, i) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return (
      <p key={i} className={i > 0 ? "mt-1.5" : ""}>
        {parts.map((part, idx) => {
          if (part.startsWith("**") && part.endsWith("**")) {
            return (
              <strong key={idx} className="font-semibold">
                {part.slice(2, -2)}
              </strong>
            );
          }
          if (part.startsWith("`") && part.endsWith("`")) {
            return (
              <code
                key={idx}
                className="rounded bg-[var(--bg-subtle)] px-1 py-0.5 font-mono text-[11px]"
              >
                {part.slice(1, -1)}
              </code>
            );
          }
          return <React.Fragment key={idx}>{part}</React.Fragment>;
        })}
      </p>
    );
  });
}

function renderCard(card: AiToolCard, idx: number) {
  switch (card.cardType) {
    case "tickets":
    case "ticket_detail":
      return (
        <TicketResultCard
          key={`${card.toolName}-${idx}`}
          cardType={card.cardType}
          data={card.data}
        />
      );
    case "workloads":
      return <WorkloadCard key={`${card.toolName}-${idx}`} data={card.data} />;
    case "github_repo":
    case "github_ticket":
    case "github_connection":
      return (
        <GitHubResultCard
          key={`${card.toolName}-${idx}`}
          cardType={card.cardType}
          data={card.data}
        />
      );
    case "projects":
    case "project_detail":
    case "members":
    case "notifications":
    case "comments":
    case "activities":
      return (
        <ProjectResultCard
          key={`${card.toolName}-${idx}`}
          cardType={card.cardType}
          data={card.data}
        />
      );
    default:
      return null;
  }
}

export function ChatMessage({
  message,
  liveApprovals,
  approvalBusy,
  onConfirmApproval,
  onCancelApproval,
  onRetry,
}: {
  message: AiMessageRecord;
  liveApprovals: AiApprovalRecord[];
  approvalBusy: boolean;
  onConfirmApproval: (approvalId: string) => void;
  onCancelApproval: (approvalId: string) => void;
  onRetry?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === "USER";
  const cards = message.structuredData?.cards ?? [];
  const embeddedApproval = message.structuredData?.pendingApproval;

  // Match latest server status for any embedded confirmation card
  const resolvedApproval = embeddedApproval
    ? liveApprovals.find(
        (a) =>
          (a.id && a.id === embeddedApproval.approvalId) ||
          (a.approvalId && a.approvalId === embeddedApproval.approvalId) ||
          (a.id && a.id === embeddedApproval.id)
      ) ?? embeddedApproval
    : undefined;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  return (
    <div
      className={`flex gap-2.5 ${isUser ? "justify-end" : "justify-start"}`}
    >
      {!isUser && (
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm">
          <Bot className="h-4 w-4" />
        </div>
      )}

      <div
        className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
          isUser
            ? "bg-indigo-600 text-white"
            : "border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 text-[var(--text-primary)]"
        }`}
      >
        <div>{renderFormattedText(message.content)}</div>

        {!isUser && cards.length > 0 && (
          <div className="mt-1 space-y-1">
            {cards.map((card, idx) => renderCard(card, idx))}
          </div>
        )}

        {!isUser && resolvedApproval && (
          <ActionConfirmationCard
            approval={resolvedApproval}
            busy={approvalBusy}
            onConfirm={onConfirmApproval}
            onCancel={onCancelApproval}
          />
        )}

        {!isUser && (
          <div className="mt-2 flex items-center gap-3 text-[10px] text-[var(--text-muted)]">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-emerald-500" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  Copy
                </>
              )}
            </button>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
              >
                <RotateCcw className="h-3 w-3" />
                Retry
              </button>
            )}
          </div>
        )}
      </div>

      {isUser && (
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]">
          <User className="h-4 w-4" />
        </div>
      )}
    </div>
  );
}
