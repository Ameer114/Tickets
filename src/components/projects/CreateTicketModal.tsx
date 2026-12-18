"use client";

import React, { useEffect, useMemo, useState } from "react";
import { GitBranch, Loader2 } from "lucide-react";
import { useToast } from "@/components/providers/ToastProvider";
import { DynamicSelect, type SelectOption } from "@/components/ui/DynamicSelect";
import { Modal } from "@/components/ui/Modal";
import {
  labelApi,
  ticketApi,
  TICKET_PRIORITIES,
  TICKET_TYPES,
  type Feature,
  type Label,
  type ProjectMember,
  type TicketPriority,
  type TicketType,
} from "@/lib/api";
import { ApiError } from "@/lib/api-client";

type CreateTicketModalProps = {
  open: boolean;
  onClose: () => void;
  projectId: string;
  githubSyncEnabled?: boolean;
  members: ProjectMember[];
  membersLoading: boolean;
  membersError: string | null;
  features: Feature[];
  featuresLoading: boolean;
  featuresError: string | null;
  labels: Label[];
  onCreated: () => void;
};

export function CreateTicketModal({
  open,
  onClose,
  projectId,
  githubSyncEnabled = false,
  members,
  membersLoading,
  membersError,
  features,
  featuresLoading,
  featuresError,
  labels,
  onCreated,
}: CreateTicketModalProps) {
  const { toast } = useToast();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [type, setType] = useState<TicketType>("TASK");
  const [priority, setPriority] = useState<TicketPriority>("MEDIUM");
  const [featureId, setFeatureId] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [selectedLabelIds, setSelectedLabelIds] = useState<string[]>([]);
  const [dueDate, setDueDate] = useState("");
  const [createGitBranch, setCreateGitBranch] = useState(githubSyncEnabled);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    Promise.resolve().then(() => {
      setCreateGitBranch(githubSyncEnabled);
    });
  }, [open, githubSyncEnabled]);

  const memberOptions: SelectOption[] = useMemo(
    () =>
      members.map((m) => ({
        value: m.userId,
        label: m.user.name || m.user.email || "Member",
        sublabel: `${m.user.email ?? ""} · ${m.role}`,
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

  const toggleLabel = (id: string) => {
    setSelectedLabelIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await ticketApi.create(projectId, {
        title,
        description: description.trim() || undefined,
        type,
        priority,
        featureId: featureId || null,
        assigneeId: assigneeId || null,
        dueDate: dueDate || null,
        githubBranchEnabled: githubSyncEnabled ? createGitBranch : false,
      });

      if (selectedLabelIds.length > 0) {
        await Promise.all(
          selectedLabelIds.map((lblId) =>
            labelApi.attachToTicket(projectId, res.ticket.id, lblId)
          )
        );
      }

      toast({
        title: "Ticket created",
        description: `${res.ticket.key} · ${res.ticket.title}`,
        variant: "success",
      });
      setTitle("");
      setDescription("");
      setType("TASK");
      setPriority("MEDIUM");
      setFeatureId("");
      setAssigneeId("");
      setSelectedLabelIds([]);
      setDueDate("");
      setCreateGitBranch(githubSyncEnabled);
      onCreated();
      window.dispatchEvent(new Event("notifications:refresh"));
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to create ticket."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create Ticket"
      description="Issue a new task, bug, or story in this project."
      size="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="t-title"
            className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
          >
            Title *
          </label>
          <input
            id="t-title"
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Implement OAuth callback validation"
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="t-desc"
            className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
          >
            Description
          </label>
          <textarea
            id="t-desc"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Steps, acceptance criteria, or context..."
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label
              htmlFor="t-type"
              className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
            >
              Type
            </label>
            <select
              id="t-type"
              value={type}
              onChange={(e) => setType(e.target.value as TicketType)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)]"
            >
              {TICKET_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="t-priority"
              className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
            >
              Priority
            </label>
            <select
              id="t-priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as TicketPriority)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)]"
            >
              {TICKET_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="t-due"
              className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
            >
              Due date
            </label>
            <input
              id="t-due"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <DynamicSelect
            id="t-assignee"
            label="Assignee (Project Members)"
            value={assigneeId}
            onChange={setAssigneeId}
            options={memberOptions}
            loading={membersLoading}
            error={membersError}
            placeholder="Unassigned"
            emptyText="No members found in this project."
            clearable
          />

          <DynamicSelect
            id="t-feature"
            label="Feature"
            value={featureId}
            onChange={setFeatureId}
            options={featureOptions}
            loading={featuresLoading}
            error={featuresError}
            placeholder="No feature"
            emptyText="No features created for this project yet."
            clearable
          />
        </div>

        {/* Create GitHub Branch Toggle */}
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <GitBranch className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500" />
              <div>
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  Create Git Branch
                </p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {!githubSyncEnabled
                    ? "Project GitHub Sync is off — enable Sync with GitHub in Project Settings to create branches."
                    : createGitBranch
                      ? "Automatically creates a ticket branch on GitHub when this ticket is created."
                      : "Off — this ticket will not create a GitHub branch."}
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              disabled={!githubSyncEnabled}
              aria-checked={githubSyncEnabled && createGitBranch}
              aria-label="Create Git Branch"
              onClick={() => setCreateGitBranch((prev) => !prev)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:ring-2 focus:ring-indigo-500/40 focus:outline-none disabled:cursor-not-allowed disabled:opacity-45 ${
                githubSyncEnabled && createGitBranch
                  ? "cursor-pointer bg-indigo-600"
                  : "cursor-pointer bg-zinc-400/50 dark:bg-zinc-700"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                  githubSyncEnabled && createGitBranch
                    ? "translate-x-6"
                    : "translate-x-1"
                }`}
              />
            </button>
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-xs font-medium text-[var(--text-secondary)]">
            Labels (Multi-select)
          </p>
          {labels.length === 0 ? (
            <p className="rounded-lg border border-dashed border-[var(--border-subtle)] px-3 py-2 text-xs text-[var(--text-muted)]">
              No labels created in this project yet.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {labels.map((lbl) => {
                const active = selectedLabelIds.includes(lbl.id);
                return (
                  <button
                    key={lbl.id}
                    type="button"
                    onClick={() => toggleLabel(lbl.id)}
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

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-2 text-xs font-medium hover:bg-[var(--bg-subtle)]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Create ticket
          </button>
        </div>
      </form>
    </Modal>
  );
}
