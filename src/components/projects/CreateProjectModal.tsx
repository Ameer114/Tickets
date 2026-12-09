"use client";

import React, { useEffect, useState } from "react";
import { FolderGit2, Loader2 } from "lucide-react";
import { useToast } from "@/components/providers/ToastProvider";
import { Modal } from "@/components/ui/Modal";
import { githubApi, projectApi, type Project } from "@/lib/api";
import { ApiError } from "@/lib/api-client";

type CreateProjectModalProps = {
  open: boolean;
  onClose: () => void;
  onCreated: (project: Project) => void;
};

export function CreateProjectModal({
  open,
  onClose,
  onCreated,
}: CreateProjectModalProps) {
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [projectKey, setProjectKey] = useState("");
  const [description, setDescription] = useState("");
  const [githubSyncEnabled, setGithubSyncEnabled] = useState(false);
  const [allowVisibilityChoice, setAllowVisibilityChoice] = useState(false);
  const [visibility, setVisibility] = useState<"private" | "public">("private");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [myGitHubLogin, setMyGitHubLogin] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    Promise.all([
      githubApi.getMyConnection().catch(() => null),
      githubApi.getPublicStatus().catch(() => null),
    ]).then(([me, pub]) => {
      if (!active) return;
      if (me?.connected && me.connection) {
        setMyGitHubLogin(me.connection.accountLogin);
        setAllowVisibilityChoice(true);
        setVisibility("private");
      } else if (pub) {
        setMyGitHubLogin(null);
        setAllowVisibilityChoice(pub.allowVisibilityChoice);
        setVisibility(pub.defaultVisibility);
      }
    });
    return () => {
      active = false;
    };
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await projectApi.create({
        name,
        projectKey,
        description: description.trim() || undefined,
        githubSyncEnabled,
        ...(githubSyncEnabled && allowVisibilityChoice ? { visibility } : {}),
      });
      const ghMsg = !githubSyncEnabled
        ? ""
        : res.github?.status === "ACTIVE"
          ? " · GitHub repository created"
          : res.github?.error
            ? ` · GitHub repo ${res.github.status?.toLowerCase()}`
            : "";
      toast({
        title: "Project created",
        description: `${res.project.projectKey} · ${res.project.name}${ghMsg}`,
        variant: "success",
      });
      setName("");
      setProjectKey("");
      setDescription("");
      setGithubSyncEnabled(false);
      onCreated(res.project);
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to create project."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create New Project"
      description="You will be assigned as Team Lead for this project."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label
              htmlFor="proj-name"
              className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
            >
              Project name *
            </label>
            <input
              id="proj-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Customer Portal"
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="proj-key"
              className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
            >
              Project key *
            </label>
            <input
              id="proj-key"
              type="text"
              required
              maxLength={10}
              value={projectKey}
              onChange={(e) => setProjectKey(e.target.value.toUpperCase())}
              placeholder="PORTAL"
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-sm uppercase text-[var(--text-primary)] focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="proj-desc"
            className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
          >
            Description
          </label>
          <textarea
            id="proj-desc"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Scope, goals, and deliverables..."
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
          />
        </div>

        {/* Sync with GitHub Toggle */}
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <FolderGit2 className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500" />
              <div>
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  Sync with GitHub
                </p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {githubSyncEnabled
                    ? "Creates a GitHub repo and auto-provisions ticket branches & push access."
                    : "Off — runs purely in TrackFlow without creating GitHub repos or branches."}
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={githubSyncEnabled}
              aria-label="Sync with GitHub"
              onClick={() => setGithubSyncEnabled((prev) => !prev)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus:ring-2 focus:ring-indigo-500/40 focus:outline-none ${
                githubSyncEnabled
                  ? "bg-indigo-600"
                  : "bg-zinc-400/50 dark:bg-zinc-700"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                  githubSyncEnabled ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>

          {githubSyncEnabled && (
            <div className="space-y-3 border-t border-[var(--border-subtle)] pt-3">
              {myGitHubLogin ? (
                <p className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-700 dark:text-emerald-300">
                  Repository will be created under your GitHub account (
                  <strong>@{myGitHubLogin}</strong>).
                </p>
              ) : (
                <p className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">
                  Tip: Connect your GitHub account in Settings → Integrations so your project automatically creates a repository under your GitHub profile.
                </p>
              )}

              {allowVisibilityChoice && (
                <div>
                  <label
                    htmlFor="proj-visibility"
                    className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    GitHub Repository Visibility
                  </label>
                  <select
                    id="proj-visibility"
                    value={visibility}
                    onChange={(e) =>
                      setVisibility(
                        e.target.value === "public" ? "public" : "private"
                      )
                    }
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="private">Private (Recommended)</option>
                    <option value="public">Public</option>
                  </select>
                </div>
              )}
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
            className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Create project
          </button>
        </div>
      </form>
    </Modal>
  );
}
