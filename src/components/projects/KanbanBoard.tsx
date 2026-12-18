"use client";

import React, { useState } from "react";
import { Calendar, Layers, Loader2, Sparkles } from "lucide-react";
import { useToast } from "@/components/providers/ToastProvider";
import {
  PriorityBadge,
  TICKET_STATUS_LABEL,
  TicketTypeBadge,
} from "@/components/ui/Badge";
import {
  ticketApi,
  TICKET_STATUSES,
  type AuthUser,
  type Label,
  type ProjectRole,
  type Ticket,
  type TicketStatus,
} from "@/lib/api";
import { ApiError } from "@/lib/api-client";
import { canChangeTicketAssignee, canEditTicket } from "@/lib/permissions";

type KanbanBoardProps = {
  projectId: string;
  tickets: Ticket[];
  ticketLabelsMap: Record<string, Label[]>;
  currentUser: AuthUser;
  myRole: ProjectRole | null;
  onSelectTicket: (ticketId: string) => void;
  onStatusUpdated: () => void;
};

export function KanbanBoard({
  projectId,
  tickets,
  ticketLabelsMap,
  currentUser,
  myRole,
  onSelectTicket,
  onStatusUpdated,
}: KanbanBoardProps) {
  const { toast } = useToast();
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTargetStatus, setDropTargetStatus] = useState<TicketStatus | null>(
    null
  );
  const [autoAssigningId, setAutoAssigningId] = useState<string | null>(null);
  const canAutoAssign = canChangeTicketAssignee(myRole);

  const handleAutoAssignCard = async (
    e: React.MouseEvent,
    ticket: Ticket
  ) => {
    e.stopPropagation();
    if (autoAssigningId) return;
    setAutoAssigningId(ticket.id);
    try {
      const res = await ticketApi.autoAssign(projectId, ticket.id);
      const devLabel =
        res.selectedDeveloper.name ||
        res.selectedDeveloper.email ||
        "Developer";
      toast({
        title: `Assigned to: ${devLabel}`,
        description: `${ticket.key} auto-assigned based on current workload.`,
        variant: "success",
      });
      onStatusUpdated();
      window.dispatchEvent(new Event("notifications:refresh"));
    } catch (err) {
      toast({
        title:
          err instanceof ApiError && err.status === 409
            ? "Ticket already assigned"
            : "Auto-assign failed",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
      onStatusUpdated();
    } finally {
      setAutoAssigningId(null);
    }
  };

  const handleDrop = async (targetStatus: TicketStatus) => {
    const ticketId = draggingId;
    setDraggingId(null);
    setDropTargetStatus(null);
    if (!ticketId) return;

    const ticket = tickets.find((t) => t.id === ticketId);
    if (!ticket || ticket.status === targetStatus) return;

    if (!canEditTicket(myRole, currentUser.id, ticket)) {
      toast({
        title: "Permission denied",
        description:
          "Only Team Lead, Teacher, Creator, or Assignee can move this ticket.",
        variant: "error",
      });
      return;
    }

    try {
      await ticketApi.update(projectId, ticketId, { status: targetStatus });
      toast({
        title: `${ticket.key} moved to ${TICKET_STATUS_LABEL[targetStatus]}`,
        variant: "success",
      });
      onStatusUpdated();
    } catch (err) {
      toast({
        title: "Failed to update status",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    }
  };

  return (
    <div className="flex gap-4 overflow-x-auto pb-4">
      {TICKET_STATUSES.map((status) => {
        const columnTickets = tickets.filter((t) => t.status === status);
        const isDropTarget = dropTargetStatus === status;

        return (
          <div
            key={status}
            onDragOver={(e) => {
              e.preventDefault();
              setDropTargetStatus(status);
            }}
            onDragLeave={() => setDropTargetStatus(null)}
            onDrop={(e) => {
              e.preventDefault();
              handleDrop(status);
            }}
            className={`flex min-h-[420px] w-72 shrink-0 flex-col rounded-xl border p-3 transition ${
              isDropTarget
                ? "border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/25"
                : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60"
            }`}
          >
            <div className="mb-3 flex items-center justify-between px-1">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                {TICKET_STATUS_LABEL[status]}
              </span>
              <span className="rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] ring-1 ring-[var(--border-subtle)]">
                {columnTickets.length}
              </span>
            </div>

            <div className="flex flex-1 flex-col gap-2.5">
              {columnTickets.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-[var(--border-subtle)] p-4 text-center text-xs text-[var(--text-muted)]">
                  No tickets
                </div>
              ) : (
                columnTickets.map((ticket) => {
                  const labels = ticketLabelsMap[ticket.id] ?? [];
                  const canDrag = canEditTicket(myRole, currentUser.id, ticket);

                  return (
                    <div
                      key={ticket.id}
                      draggable={canDrag}
                      onDragStart={() => setDraggingId(ticket.id)}
                      onDragEnd={() => {
                        setDraggingId(null);
                        setDropTargetStatus(null);
                      }}
                      onClick={() => onSelectTicket(ticket.id)}
                      className={`group cursor-pointer rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 shadow-xs transition hover:border-indigo-400 ${
                        draggingId === ticket.id ? "opacity-50" : ""
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                          {ticket.key}
                        </span>
                        <PriorityBadge priority={ticket.priority} />
                      </div>

                      <p className="mt-2 line-clamp-2 text-xs font-medium text-[var(--text-primary)] group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                        {ticket.title}
                      </p>

                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <TicketTypeBadge type={ticket.type} />
                        {ticket.feature && (
                          <span className="inline-flex items-center gap-1 rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                            <Layers className="h-2.5 w-2.5" />
                            {ticket.feature.name}
                          </span>
                        )}
                      </div>

                      {labels.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {labels.map((lbl) => (
                            <span
                              key={lbl.id}
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ring-1 ring-inset ring-[var(--border-subtle)]"
                            >
                              <span
                                className="h-1.5 w-1.5 rounded-full"
                                style={{
                                  backgroundColor: lbl.color || "#64748b",
                                }}
                              />
                              {lbl.name}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2 text-[11px] text-[var(--text-muted)]">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate">
                            {ticket.assignee
                              ? ticket.assignee.name || ticket.assignee.email
                              : "Unassigned"}
                          </span>
                          {!ticket.assigneeId &&
                            canAutoAssign &&
                            ticket.status !== "DONE" &&
                            ticket.status !== "CANCELLED" && (
                              <button
                                type="button"
                                disabled={Boolean(autoAssigningId)}
                                onClick={(e) => handleAutoAssignCard(e, ticket)}
                                className="inline-flex shrink-0 items-center gap-1 rounded border border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600 hover:bg-indigo-500/20 disabled:opacity-50 dark:text-indigo-400"
                              >
                                {autoAssigningId === ticket.id ? (
                                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                ) : (
                                  <Sparkles className="h-2.5 w-2.5" />
                                )}
                                Auto-Assign
                              </button>
                            )}
                        </div>
                        {ticket.dueDate && (
                          <span className="inline-flex shrink-0 items-center gap-1">
                            <Calendar className="h-3 w-3" />
                            {new Date(ticket.dueDate).toLocaleDateString()}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
