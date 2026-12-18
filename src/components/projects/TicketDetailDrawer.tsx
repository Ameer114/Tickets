"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Loader2,
  MessageSquare,
  Paperclip,
  Send,
  Sparkles,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { TicketGitHubSection } from "@/components/projects/TicketGitHubSection";
import { useToast } from "@/components/providers/ToastProvider";
import { TICKET_STATUS_LABEL } from "@/components/ui/Badge";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DynamicSelect, type SelectOption } from "@/components/ui/DynamicSelect";
import { Skeleton } from "@/components/ui/Skeleton";
import {
  commentApi,
  labelApi,
  ticketApi,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  TICKET_TYPES,
  type AuthUser,
  type Feature,
  type Label,
  type ProjectMember,
  type ProjectRole,
  type Ticket,
  type TicketActivity,
  type TicketComment,
  type TicketPriority,
  type TicketStatus,
  type TicketType,
} from "@/lib/api";
import { ApiError } from "@/lib/api-client";
import {
  canChangeTicketAssignee,
  canDeleteTickets,
  canEditTicket,
  canManageComment,
} from "@/lib/permissions";

type TicketDetailDrawerProps = {
  projectId: string;
  ticketId: string | null;
  currentUser: AuthUser;
  myRole: ProjectRole | null;
  members: ProjectMember[];
  features: Feature[];
  projectLabels: Label[];
  onClose: () => void;
  onUpdated: () => void;
};

export function TicketDetailDrawer({
  projectId,
  ticketId,
  currentUser,
  myRole,
  members,
  features,
  projectLabels,
  onClose,
  onUpdated,
}: TicketDetailDrawerProps) {
  const { toast } = useToast();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [ticketLabels, setTicketLabels] = useState<Label[]>([]);
  const [comments, setComments] = useState<TicketComment[]>([]);
  const [activities, setActivities] = useState<TicketActivity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Form fields
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [type, setType] = useState<TicketType>("TASK");
  const [status, setStatus] = useState<TicketStatus>("BACKLOG");
  const [priority, setPriority] = useState<TicketPriority>("MEDIUM");
  const [featureId, setFeatureId] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [autoAssigning, setAutoAssigning] = useState(false);

  // Comments & delete dialog
  const [newComment, setNewComment] = useState("");
  const [postingComment, setPostingComment] = useState(false);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState("");
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const populateFields = useCallback((t: Ticket) => {
    setTicket(t);
    setTitle(t.title);
    setDescription(t.description ?? "");
    setType(t.type);
    setStatus(t.status);
    setPriority(t.priority);
    setFeatureId(t.featureId ?? "");
    setAssigneeId(t.assigneeId ?? "");
    setDueDate(t.dueDate ? t.dueDate.slice(0, 10) : "");
  }, []);

  const fetchAll = useCallback(
    async (tid: string) => {
      const [tRes, lRes, cRes, aRes] = await Promise.all([
        ticketApi.get(projectId, tid),
        labelApi.listForTicket(projectId, tid),
        commentApi.list(projectId, tid),
        ticketApi.listActivities(projectId, tid),
      ]);
      populateFields(tRes.ticket);
      setTicketLabels(lRes.labels);
      setComments(cRes.comments);
      setActivities(aRes.activities);
    },
    [projectId, populateFields]
  );

  useEffect(() => {
    if (!ticketId) return;
    let active = true;
    (async () => {
      try {
        await fetchAll(ticketId);
      } catch (err) {
        if (active) {
          setError(
            err instanceof ApiError ? err.message : "Failed to load ticket."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [ticketId, fetchAll]);

  useEffect(() => {
    if (!ticketId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ticketId, onClose]);

  const memberOptions: SelectOption[] = useMemo(
    () =>
      members.map((m) => ({
        value: m.userId,
        label: m.user.name || m.user.email || "Member",
        sublabel: m.role,
      })),
    [members]
  );

  const featureOptions: SelectOption[] = useMemo(
    () =>
      features.map((f) => ({
        value: f.id,
        label: f.name,
        sublabel: f.status.replace("_", " "),
      })),
    [features]
  );

  if (!ticketId) return null;

  const editable = ticket
    ? canEditTicket(myRole, currentUser.id, ticket)
    : false;
  const assigneeEditable = canChangeTicketAssignee(myRole);
  const deletable = canDeleteTickets(myRole);

  const canAutoAssign =
    Boolean(ticket) &&
    !ticket?.assigneeId &&
    assigneeEditable &&
    ticket?.status !== "DONE" &&
    ticket?.status !== "CANCELLED";

  const latestAutoAssignActivity = activities.find(
    (act) => act.action === "TICKET_AUTO_ASSIGNED"
  );
  const isAutoAssignedCurrent =
    Boolean(ticket?.assigneeId) &&
    Boolean(latestAutoAssignActivity) &&
    (latestAutoAssignActivity?.details as { newAssigneeId?: string } | null)
      ?.newAssigneeId === ticket?.assigneeId;

  const handleAutoAssign = async () => {
    if (!ticketId || autoAssigning) return;
    setAutoAssigning(true);
    try {
      const res = await ticketApi.autoAssign(projectId, ticketId);
      const devLabel =
        res.selectedDeveloper.name ||
        res.selectedDeveloper.email ||
        "Developer";
      toast({
        title: `Assigned to: ${devLabel}`,
        description: `Auto-assigned based on current workload (${res.selectedDeveloper.activeTicketCount} active tickets).`,
        variant: "success",
      });
      await fetchAll(ticketId);
      onUpdated();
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
      await fetchAll(ticketId);
      onUpdated();
    } finally {
      setAutoAssigning(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editable) return;
    setSaving(true);
    try {
      await ticketApi.update(projectId, ticketId, {
        title,
        description: description.trim() ? description : null,
        type,
        status,
        priority,
        featureId: featureId || null,
        ...(assigneeEditable ? { assigneeId: assigneeId || null } : {}),
        dueDate: dueDate || null,
      });
      await fetchAll(ticketId);
      onUpdated();
      window.dispatchEvent(new Event("notifications:refresh"));
      toast({ title: "Ticket updated", variant: "success" });
    } catch (err) {
      toast({
        title: "Failed to update ticket",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await ticketApi.delete(projectId, ticketId);
      toast({ title: "Ticket deleted", variant: "success" });
      onUpdated();
      onClose();
    } catch (err) {
      toast({
        title: "Failed to delete ticket",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    } finally {
      setDeleting(false);
      setConfirmDeleteOpen(false);
    }
  };

  const handleToggleLabel = async (lbl: Label) => {
    const isAttached = ticketLabels.some((item) => item.id === lbl.id);
    try {
      if (isAttached) {
        await labelApi.removeFromTicket(projectId, ticketId, lbl.id);
      } else {
        await labelApi.attachToTicket(projectId, ticketId, lbl.id);
      }
      const lRes = await labelApi.listForTicket(projectId, ticketId);
      setTicketLabels(lRes.labels);
      onUpdated();
    } catch (err) {
      toast({
        title: "Label update failed",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim()) return;
    setPostingComment(true);
    try {
      await commentApi.create(projectId, ticketId, newComment);
      setNewComment("");
      await fetchAll(ticketId);
    } catch (err) {
      toast({
        title: "Comment failed",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    } finally {
      setPostingComment(false);
    }
  };

  const handleUpdateComment = async (commentId: string) => {
    try {
      await commentApi.update(
        projectId,
        ticketId,
        commentId,
        editingCommentText
      );
      setEditingCommentId(null);
      await fetchAll(ticketId);
    } catch (err) {
      toast({
        title: "Failed to edit comment",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      await commentApi.delete(projectId, ticketId, commentId);
      await fetchAll(ticketId);
    } catch (err) {
      toast({
        title: "Failed to delete comment",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    }
  };

  const chronologicalActivities = [...activities].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-3xl flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        aria-label="Ticket details"
      >
        {/* Top Bar */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="rounded-md bg-indigo-50 px-2.5 py-1 font-mono text-xs font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
              {ticket?.key ?? "..."}
            </span>
            {ticket && (
              <span className="text-xs text-[var(--text-secondary)]">
                Created by{" "}
                {ticket.createdBy?.name || ticket.createdBy?.email || "Member"}{" "}
                on {new Date(ticket.createdAt).toLocaleDateString()}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {deletable && ticket && (
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(true)}
                className="rounded-md p-1.5 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                title="Delete ticket"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              aria-label="Close panel"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {loading ? (
            <div className="space-y-4">
              <Skeleton className="h-8 w-3/4" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-40 w-full" />
            </div>
          ) : error || !ticket ? (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
              {error ?? "Ticket not found."}
            </div>
          ) : (
            <div className="space-y-8">
              <form onSubmit={handleSave} className="space-y-4">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                    Title
                  </label>
                  <input
                    type="text"
                    required
                    disabled={!editable}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm font-medium text-[var(--text-primary)] disabled:opacity-70"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                    Description
                  </label>
                  <textarea
                    rows={3}
                    disabled={!editable}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="No description provided."
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] disabled:opacity-70"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Status
                    </label>
                    <select
                      disabled={!editable}
                      value={status}
                      onChange={(e) =>
                        setStatus(e.target.value as TicketStatus)
                      }
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] disabled:opacity-70"
                    >
                      {TICKET_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {TICKET_STATUS_LABEL[st]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Priority
                    </label>
                    <select
                      disabled={!editable}
                      value={priority}
                      onChange={(e) =>
                        setPriority(e.target.value as TicketPriority)
                      }
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] disabled:opacity-70"
                    >
                      {TICKET_PRIORITIES.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Type
                    </label>
                    <select
                      disabled={!editable}
                      value={type}
                      onChange={(e) => setType(e.target.value as TicketType)}
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] disabled:opacity-70"
                    >
                      {TICKET_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <DynamicSelect
                      label="Assignee"
                      value={assigneeId}
                      onChange={setAssigneeId}
                      options={memberOptions}
                      placeholder="Unassigned"
                      emptyText="No project members."
                      disabled={!assigneeEditable || autoAssigning}
                      clearable={assigneeEditable}
                    />
                    {canAutoAssign && (
                      <button
                        type="button"
                        disabled={autoAssigning}
                        onClick={handleAutoAssign}
                        className="mt-1.5 inline-flex items-center gap-1.5 rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-60 dark:text-indigo-300"
                      >
                        {autoAssigning ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Sparkles className="h-3 w-3" />
                        )}
                        {autoAssigning ? "Auto-assigning..." : "Auto-Assign"}
                      </button>
                    )}
                    {ticket.assignee && isAutoAssignedCurrent && (
                      <p className="mt-1 inline-flex items-center gap-1 text-[10px] font-medium text-indigo-600 dark:text-indigo-400">
                        <Sparkles className="h-2.5 w-2.5" />
                        Auto-assigned based on current workload
                      </p>
                    )}
                    {!assigneeEditable && (
                      <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                        Only Team Lead can change assignee
                      </p>
                    )}
                  </div>

                  <DynamicSelect
                    label="Feature"
                    value={featureId}
                    onChange={setFeatureId}
                    options={featureOptions}
                    placeholder="No feature"
                    emptyText="No features in project."
                    disabled={!editable}
                    clearable
                  />

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                      Due date
                    </label>
                    <input
                      type="date"
                      disabled={!editable}
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] disabled:opacity-70"
                    />
                  </div>
                </div>

                {editable ? (
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      {saving && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      Save changes
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-muted)]">
                    Read-only view. Only Team Lead, Teacher, Creator, or
                    Assignee can edit this ticket.
                  </p>
                )}
              </form>

              {/* Labels Section */}
              <div className="border-t border-[var(--border-subtle)] pt-5">
                <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                  <Tag className="h-3.5 w-3.5 text-indigo-500" />
                  Labels
                </div>
                {projectLabels.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    No labels created in this project yet.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {projectLabels.map((lbl) => {
                      const active = ticketLabels.some((t) => t.id === lbl.id);
                      return (
                        <button
                          key={lbl.id}
                          type="button"
                          onClick={() => handleToggleLabel(lbl)}
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                            active
                              ? "border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                              : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                          }`}
                        >
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: lbl.color || "#64748b" }}
                          />
                          {lbl.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* GitHub Branch, Permissions, Pull Requests & Commits */}
              <TicketGitHubSection
                projectId={projectId}
                ticket={ticket}
                currentUserId={currentUser.id}
                myRole={myRole}
                onChanged={async () => {
                  await fetchAll(ticket.id);
                  onUpdated();
                }}
              />

              {/* Attachments Honest Backend Integration Notice */}
              <div className="border-t border-[var(--border-subtle)] pt-5">
                <div className="rounded-lg border border-dashed border-[var(--border-subtle)] p-3 text-xs">
                  <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                    <Paperclip className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                    Attachments
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                    Attachment upload and listing endpoints are not yet
                    implemented on the backend.
                  </p>
                </div>
              </div>

              {/* Comments Section */}
              <div className="border-t border-[var(--border-subtle)] pt-5">
                <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                  <MessageSquare className="h-3.5 w-3.5 text-indigo-500" />
                  Comments ({comments.length})
                </div>

                <div className="space-y-3">
                  {comments.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">
                      No comments yet.
                    </p>
                  ) : (
                    comments.map((c) => {
                      const canManage = canManageComment(
                        myRole,
                        currentUser.id,
                        c.authorId
                      );
                      return (
                        <div
                          key={c.id}
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[var(--text-primary)]">
                              {c.author.name || c.author.email}
                            </span>
                            <span className="text-[11px] text-[var(--text-muted)]">
                              {new Date(c.createdAt).toLocaleString()}
                            </span>
                          </div>

                          {editingCommentId === c.id ? (
                            <div className="mt-2 space-y-2">
                              <textarea
                                rows={2}
                                value={editingCommentText}
                                onChange={(e) =>
                                  setEditingCommentText(e.target.value)
                                }
                                className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
                              />
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleUpdateComment(c.id)}
                                  className="rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingCommentId(null)}
                                  className="rounded border border-[var(--border-subtle)] px-2.5 py-1 text-[11px]"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <p className="mt-1.5 whitespace-pre-wrap text-[var(--text-secondary)]">
                                {c.content}
                              </p>
                              {canManage && (
                                <div className="mt-2 flex gap-3 text-[11px]">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingCommentId(c.id);
                                      setEditingCommentText(c.content);
                                    }}
                                    className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                                  >
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteComment(c.id)}
                                    className="font-medium text-red-600 hover:underline dark:text-red-400"
                                  >
                                    Delete
                                  </button>
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      );
                    })
                  )}

                  <form onSubmit={handleAddComment} className="flex gap-2 pt-1">
                    <input
                      type="text"
                      value={newComment}
                      onChange={(e) => setNewComment(e.target.value)}
                      placeholder="Write a comment..."
                      className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-indigo-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={postingComment || !newComment.trim()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Post
                    </button>
                  </form>
                </div>
              </div>

              {/* Activity Timeline (Chronological) */}
              <div className="border-t border-[var(--border-subtle)] pt-5">
                <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                  <Activity className="h-3.5 w-3.5 text-indigo-500" />
                  Activity Timeline ({chronologicalActivities.length})
                </div>

                {chronologicalActivities.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    No activity events recorded for this ticket yet.
                  </p>
                ) : (
                  <div className="space-y-2.5 border-l-2 border-[var(--border-subtle)] pl-4">
                    {chronologicalActivities.map((act) => (
                      <div key={act.id} className="relative text-xs">
                        <span className="absolute top-1.5 -left-[21px] h-2 w-2 rounded-full bg-indigo-500" />
                        <p className="font-medium text-[var(--text-primary)]">
                          {act.action.replaceAll("_", " ")}
                        </p>
                        <p className="text-[11px] text-[var(--text-secondary)]">
                          {act.user?.name || act.user?.email || "System"} ·{" "}
                          {new Date(act.createdAt).toLocaleString()}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </aside>

      <ConfirmDialog
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        onConfirm={handleDelete}
        title={`Delete ${ticket?.key ?? "ticket"}?`}
        description="This action permanently deletes the ticket, its comments, and label associations."
        confirmLabel="Delete ticket"
        variant="danger"
        loading={deleting}
      />
    </div>
  );
}
