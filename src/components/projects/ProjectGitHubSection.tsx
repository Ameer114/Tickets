"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FolderGit2,
  GitBranch,
  Globe,
  Loader2,
  Lock,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { useToast } from "@/components/providers/ToastProvider";
import {
  githubApi,
  type ProjectGitHubIntegrationResponse,
  type ProjectRole,
  type ProvisioningStatus,
} from "@/lib/api";
import { ApiError } from "@/lib/api-client";

const STATUS_BADGE: Record<
  ProvisioningStatus,
  { label: string; className: string; icon: React.ComponentType<{ className?: string }> }
> = {
  ACTIVE: {
    label: "Connected",
    className:
      "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20",
    icon: CheckCircle2,
  },
  PENDING: {
    label: "Pending",
    className:
      "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20",
    icon: Loader2,
  },
  FAILED: {
    label: "Failed",
    className:
      "bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/20",
    icon: XCircle,
  },
  REVOKED: {
    label: "Revoked",
    className:
      "bg-zinc-500/10 text-zinc-700 dark:text-zinc-300 border-zinc-500/20",
    icon: AlertTriangle,
  },
  NOT_CONFIGURED: {
    label: "Not Configured",
    className:
      "bg-zinc-500/10 text-[var(--text-secondary)] border-[var(--border-subtle)]",
    icon: AlertTriangle,
  },
};

export function ProjectGitHubSection({
  projectId,
  myRole,
  editable = false,
}: {
  projectId: string;
  myRole: ProjectRole | null;
  editable?: boolean;
}) {
  const { toast } = useToast();
  const [data, setData] = useState<ProjectGitHubIntegrationResponse | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);

  const [defaultBranch, setDefaultBranch] = useState("main");
  const [branchNamingPattern, setBranchNamingPattern] =
    useState("{key}-{slug}");

  const loadData = useCallback(async () => {
    try {
      const res = await githubApi.getProjectIntegration(projectId);
      setData(res);
      if (res.repository) {
        setDefaultBranch(res.repository.defaultBranch || "main");
        setBranchNamingPattern(
          res.repository.branchNamingPattern || "{key}-{slug}"
        );
      }
    } catch {
      // handled silently in widget
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void Promise.resolve().then(() => loadData());
  }, [loadData]);

  const isTeamLead = myRole === "TEAM_LEAD";

  const handleRetryProvisioning = async () => {
    setRetrying(true);
    try {
      const res = await githubApi.retryProjectRepo(projectId);
      setData(res);
      toast({
        title:
          res.repository?.provisioningStatus === "ACTIVE"
            ? "GitHub repository connected"
            : "Provisioning attempted",
        description: res.repository?.lastError || res.message,
        variant:
          res.repository?.provisioningStatus === "ACTIVE"
            ? "success"
            : "error",
      });
    } catch (err) {
      toast({
        title: "Provisioning retry failed",
        description: err instanceof ApiError ? err.message : "Try again.",
        variant: "error",
      });
    } finally {
      setRetrying(false);
    }
  };

  const handleSaveRepoSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await githubApi.updateProjectIntegration(projectId, {
        defaultBranch,
        branchNamingPattern,
      });
      await loadData();
      toast({
        title: "GitHub branch settings updated",
        variant: "success",
      });
    } catch (err) {
      toast({
        title: "Update failed",
        description: err instanceof ApiError ? err.message : "Try again.",
        variant: "error",
      });
    } finally {
      setSavingConfig(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading GitHub integration...
        </div>
      </div>
    );
  }

  const syncEnabled = data?.githubSyncEnabled ?? false;
  const repo = data?.repository ?? null;
  const status: ProvisioningStatus =
    repo?.provisioningStatus ?? "NOT_CONFIGURED";
  const badge = STATUS_BADGE[status];
  const BadgeIcon = badge.icon;

  const handleToggleSync = async () => {
    setSavingConfig(true);
    try {
      const next = !syncEnabled;
      await githubApi.updateProjectIntegration(projectId, {
        githubSyncEnabled: next,
      });
      await loadData();
      toast({
        title: next ? "GitHub Sync enabled" : "GitHub Sync turned off",
        description: next
          ? "New tickets will create branches and you can provision the repo below."
          : "New tickets will not create GitHub branches.",
        variant: "info",
      });
    } catch (err) {
      toast({
        title: "Failed to toggle GitHub sync",
        description: err instanceof ApiError ? err.message : "Try again.",
        variant: "error",
      });
    } finally {
      setSavingConfig(false);
    }
  };

  if (!syncEnabled) {
    return (
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <FolderGit2 className="h-4 w-4 text-[var(--text-muted)]" />
              GitHub Sync Disabled
            </h3>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              This project runs in standard mode without GitHub repository or ticket branch automation.
            </p>
          </div>
          <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
            Off
          </span>
        </div>
        {editable && isTeamLead && (
          <button
            type="button"
            disabled={savingConfig}
            onClick={handleToggleSync}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)] disabled:opacity-50"
          >
            {savingConfig && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Enable GitHub Sync for this Project
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <FolderGit2 className="h-4 w-4" />
            GitHub Repository
          </h3>
          <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
            {repo?.owner
              ? `Owner: @${repo.owner}`
              : "Links to project owner's connected GitHub account"}
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.className}`}
        >
          <BadgeIcon
            className={`h-3 w-3 ${status === "PENDING" ? "animate-spin" : ""}`}
          />
          {badge.label}
        </span>
      </div>

      {repo ? (
        <dl className="space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[var(--text-secondary)]">Repository</dt>
            <dd className="min-w-0 truncate">
              {repo.htmlUrl ? (
                <a
                  href={repo.htmlUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  {repo.fullName}
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
              ) : (
                <span className="font-mono text-[var(--text-primary)]">
                  {repo.fullName}
                </span>
              )}
            </dd>
          </div>

          <div className="flex items-center justify-between gap-2">
            <dt className="text-[var(--text-secondary)]">Visibility</dt>
            <dd className="inline-flex items-center gap-1 font-medium capitalize text-[var(--text-primary)]">
              {repo.isPrivate ? (
                <Lock className="h-3 w-3 text-amber-500" />
              ) : (
                <Globe className="h-3 w-3 text-emerald-500" />
              )}
              {repo.visibility}
            </dd>
          </div>

          <div className="flex items-center justify-between gap-2">
            <dt className="text-[var(--text-secondary)]">Default Branch</dt>
            <dd className="inline-flex items-center gap-1 font-mono text-[var(--text-primary)]">
              <GitBranch className="h-3 w-3 text-[var(--text-muted)]" />
              {repo.defaultBranch || "main"}
            </dd>
          </div>

          {repo.lastSyncedAt && (
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-secondary)]">Last Synced</dt>
              <dd className="text-[11px] text-[var(--text-muted)]">
                {new Date(repo.lastSyncedAt).toLocaleString()}
              </dd>
            </div>
          )}
        </dl>
      ) : (
        <p className="text-xs text-[var(--text-secondary)]">
          No GitHub repository has been linked to this project yet. Connect your GitHub account under{" "}
          <a
            href="/settings?tab=integrations"
            className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
          >
            Settings → Integrations
          </a>{" "}
          and click below to provision the repository in your GitHub account.
        </p>
      )}

      {repo?.lastError && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-[11px] text-red-700 dark:text-red-300">
          {repo.lastError}
        </div>
      )}

      {isTeamLead && (status !== "ACTIVE" || !repo) && (
        <button
          type="button"
          disabled={retrying}
          onClick={handleRetryProvisioning}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)] disabled:opacity-50"
        >
          {retrying ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          {repo ? "Retry GitHub Repository Provisioning" : "Provision GitHub Repository"}
        </button>
      )}

      {editable && isTeamLead && repo && (
        <form
          onSubmit={handleSaveRepoSettings}
          className="space-y-3 border-t border-[var(--border-subtle)] pt-4"
        >
          <p className="text-xs font-semibold text-[var(--text-primary)]">
            Branch Workflow Rules
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                Base Branch for Tickets
              </label>
              <input
                type="text"
                value={defaultBranch}
                onChange={(e) => setDefaultBranch(e.target.value)}
                placeholder="main"
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                Branch Naming Convention
              </label>
              <input
                type="text"
                value={branchNamingPattern}
                onChange={(e) => setBranchNamingPattern(e.target.value)}
                placeholder="{key}-{slug}"
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)]"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={savingConfig}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {savingConfig && <Loader2 className="h-3 w-3 animate-spin" />}
            Save Branch Settings
          </button>
        </form>
      )}
    </div>
  );
}
