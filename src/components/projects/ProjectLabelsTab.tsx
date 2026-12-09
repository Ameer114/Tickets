"use client";

import React, { useState } from "react";
import { Pencil, Plus, Tag, Trash2 } from "lucide-react";
import { useToast } from "@/components/providers/ToastProvider";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { labelApi, type Label, type ProjectRole } from "@/lib/api";
import { ApiError } from "@/lib/api-client";
import { canDeleteLabels } from "@/lib/permissions";

const COLOR_PRESETS = [
  "#4F46E5",
  "#2563EB",
  "#10B981",
  "#F59E0B",
  "#EF4444",
  "#8B5CF6",
];

type ProjectLabelsTabProps = {
  projectId: string;
  myRole: ProjectRole | null;
  labels: Label[];
  onRefresh: () => void;
};

export function ProjectLabelsTab({
  projectId,
  myRole,
  labels,
  onRefresh,
}: ProjectLabelsTabProps) {
  const { toast } = useToast();
  const canDelete = canDeleteLabels(myRole);

  const [name, setName] = useState("");
  const [color, setColor] = useState("#4F46E5");
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState("#4F46E5");

  const [deleteTarget, setDeleteTarget] = useState<Label | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await labelApi.create(projectId, { name, color });
      toast({ title: "Label created", variant: "success" });
      setName("");
      onRefresh();
    } catch (err) {
      toast({
        title: "Failed to create label",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    } finally {
      setCreating(false);
    }
  };

  const handleSaveEdit = async (labelId: string) => {
    try {
      await labelApi.update(projectId, labelId, {
        name: editName,
        color: editColor,
      });
      toast({ title: "Label updated", variant: "success" });
      setEditingId(null);
      onRefresh();
    } catch (err) {
      toast({
        title: "Failed to update label",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await labelApi.delete(projectId, deleteTarget.id);
      toast({ title: "Label deleted", variant: "success" });
      setDeleteTarget(null);
      onRefresh();
    } catch (err) {
      toast({
        title: "Failed to delete label",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-4">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          Create Label
        </h3>
        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
          All project members can create and update labels.
        </p>

        <form onSubmit={handleCreate} className="mt-4 space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Label name *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="frontend, security, blocked..."
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Color
            </label>
            <div className="flex items-center gap-2">
              <label
                className="relative h-8 w-8 shrink-0 cursor-pointer rounded-full border border-[var(--border-subtle)]"
                style={{ backgroundColor: color }}
              >
                <input
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value.toUpperCase())}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </label>
              <div className="flex flex-wrap gap-1.5">
                {COLOR_PRESETS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setColor(hex)}
                    className={`h-5 w-5 rounded-full ${
                      color.toUpperCase() === hex
                        ? "ring-2 ring-indigo-500 ring-offset-1"
                        : ""
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={creating}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            {creating ? "Creating..." : "Create Label"}
          </button>
        </form>
      </div>

      <div className="lg:col-span-8">
        {labels.length === 0 ? (
          <EmptyState
            icon={Tag}
            title="No labels yet"
            description="Create labels to categorize tickets across your board and backlog."
          />
        ) : (
          <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Label</th>
                  <th className="px-4 py-3 font-semibold">Hex</th>
                  <th className="px-4 py-3 font-semibold">Tickets</th>
                  <th className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {labels.map((lbl) => (
                  <tr key={lbl.id}>
                    <td className="px-4 py-3">
                      {editingId === lbl.id ? (
                        <div className="flex items-center gap-2">
                          <label
                            className="relative h-6 w-6 shrink-0 cursor-pointer rounded-full border border-[var(--border-subtle)]"
                            style={{ backgroundColor: editColor }}
                          >
                            <input
                              type="color"
                              value={editColor}
                              onChange={(e) =>
                                setEditColor(e.target.value.toUpperCase())
                              }
                              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                            />
                          </label>
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs"
                          />
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: lbl.color || "#64748b" }}
                          />
                          <span className="font-medium text-[var(--text-primary)]">
                            {lbl.name}
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-[var(--text-muted)]">
                      {lbl.color || "—"}
                    </td>
                    <td className="px-4 py-3 text-[var(--text-secondary)]">
                      {lbl._count?.tickets ?? 0}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {editingId === lbl.id ? (
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(lbl.id)}
                            className="rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded border border-[var(--border-subtle)] px-2.5 py-1 text-[11px]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(lbl.id);
                              setEditName(lbl.name);
                              setEditColor(lbl.color || "#4F46E5");
                            }}
                            className="rounded border border-[var(--border-subtle)] p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                            title="Edit label"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(lbl)}
                              className="rounded border border-[var(--border-subtle)] p-1 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                              title="Delete label"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={`Delete label "${deleteTarget?.name ?? ""}"?`}
        description="This label will be removed from all tickets in this project."
        confirmLabel="Delete label"
        variant="danger"
        loading={deleting}
      />
    </div>
  );
}
