"use client";

import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Layers, Pencil, Plus, Trash2 } from "lucide-react";
import { useToast } from "@/components/providers/ToastProvider";
import { FeatureStatusBadge, TicketStatusBadge } from "@/components/ui/Badge";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import {
  featureApi,
  FEATURE_STATUSES,
  type Feature,
  type FeatureStatus,
  type ProjectRole,
  type Ticket,
} from "@/lib/api";
import { ApiError } from "@/lib/api-client";
import { canManageFeatures } from "@/lib/permissions";

type ProjectFeaturesTabProps = {
  projectId: string;
  myRole: ProjectRole | null;
  features: Feature[];
  tickets: Ticket[];
  onRefresh: () => void;
  onSelectTicket: (ticketId: string) => void;
};

export function ProjectFeaturesTab({
  projectId,
  myRole,
  features,
  tickets,
  onRefresh,
  onSelectTicket,
}: ProjectFeaturesTabProps) {
  const { toast } = useToast();
  const canManage = canManageFeatures(myRole);

  const [statusFilter, setStatusFilter] = useState<FeatureStatus | "ALL">(
    "ALL"
  );
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);

  // Edit modal
  const [editing, setEditing] = useState<Feature | null>(null);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editStatus, setEditStatus] = useState<FeatureStatus>("PLANNED");
  const [saving, setSaving] = useState(false);

  // Delete confirm
  const [deletingTarget, setDeletingTarget] = useState<Feature | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filtered = useMemo(() => {
    if (statusFilter === "ALL") return features;
    return features.filter((f) => f.status === statusFilter);
  }, [features, statusFilter]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await featureApi.create(projectId, {
        name,
        description: description.trim() || null,
      });
      toast({ title: "Feature created", variant: "success" });
      setName("");
      setDescription("");
      setCreateOpen(false);
      onRefresh();
    } catch (err) {
      toast({
        title: "Failed to create feature",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    } finally {
      setCreating(false);
    }
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      await featureApi.update(projectId, editing.id, {
        name: editName,
        description: editDesc.trim() ? editDesc : null,
        status: editStatus,
      });
      toast({ title: "Feature updated", variant: "success" });
      setEditing(null);
      onRefresh();
    } catch (err) {
      toast({
        title: "Failed to update feature",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deletingTarget) return;
    setDeleting(true);
    try {
      await featureApi.delete(projectId, deletingTarget.id);
      toast({ title: "Feature deleted", variant: "success" });
      setDeletingTarget(null);
      onRefresh();
    } catch (err) {
      toast({
        title: "Failed to delete feature",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as FeatureStatus | "ALL")
            }
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="ALL">All Feature Statuses</option>
            {FEATURE_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st.replace("_", " ")}
              </option>
            ))}
          </select>
          <span className="text-xs text-[var(--text-muted)]">
            {filtered.length} features
          </span>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="h-3.5 w-3.5" />
            New Feature
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="No features found"
          description={
            canManage
              ? "Group related tickets under project features to track delivery."
              : "No features match the current filter."
          }
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((feat) => {
            const associatedTickets = tickets.filter(
              (t) => t.featureId === feat.id
            );
            const isExpanded = expandedId === feat.id;

            return (
              <div
                key={feat.id}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedId(isExpanded ? null : feat.id)
                        }
                        className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)] hover:text-indigo-600"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4" />
                        ) : (
                          <ChevronRight className="h-4 w-4" />
                        )}
                        {feat.name}
                      </button>
                      <FeatureStatusBadge status={feat.status} />
                      <span className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                        {feat._count?.tickets ?? associatedTickets.length}{" "}
                        tickets
                      </span>
                    </div>
                    {feat.description && (
                      <p className="mt-1 pl-5 text-xs text-[var(--text-secondary)]">
                        {feat.description}
                      </p>
                    )}
                    <p className="mt-1 pl-5 text-[11px] text-[var(--text-muted)]">
                      Created {new Date(feat.createdAt).toLocaleDateString()}
                    </p>
                  </div>

                  {canManage && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(feat);
                          setEditName(feat.name);
                          setEditDesc(feat.description ?? "");
                          setEditStatus(feat.status);
                        }}
                        className="rounded-md border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                        title="Edit feature"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingTarget(feat)}
                        className="rounded-md border border-[var(--border-subtle)] p-1.5 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                        title="Delete feature"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {isExpanded && (
                  <div className="mt-3 border-t border-[var(--border-subtle)] pt-3 pl-5">
                    <p className="mb-2 text-[11px] font-semibold text-[var(--text-muted)] uppercase">
                      Associated Tickets
                    </p>
                    {associatedTickets.length === 0 ? (
                      <p className="text-xs text-[var(--text-muted)]">
                        No tickets linked to this feature yet.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {associatedTickets.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => onSelectTicket(t.id)}
                            className="flex w-full items-center justify-between rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-left text-xs hover:border-indigo-400"
                          >
                            <div className="flex items-center gap-2 truncate">
                              <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                                {t.key}
                              </span>
                              <span className="truncate font-medium text-[var(--text-primary)]">
                                {t.title}
                              </span>
                            </div>
                            <TicketStatusBadge status={t.status} />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Create Feature Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Feature"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Name *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Authentication & SSO"
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Description
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-2 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {creating ? "Creating..." : "Create feature"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Feature Modal */}
      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="Edit Feature"
      >
        <form onSubmit={handleEdit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Name *
            </label>
            <input
              type="text"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Status
            </label>
            <select
              value={editStatus}
              onChange={(e) => setEditStatus(e.target.value as FeatureStatus)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm"
            >
              {FEATURE_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st.replace("_", " ")}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Description
            </label>
            <textarea
              rows={3}
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-2 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save changes"}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingTarget)}
        onClose={() => setDeletingTarget(null)}
        onConfirm={handleDelete}
        title={`Delete feature "${deletingTarget?.name ?? ""}"?`}
        description="Associated tickets will remain in the project with their feature set to null."
        confirmLabel="Delete feature"
        variant="danger"
        loading={deleting}
      />
    </div>
  );
}
