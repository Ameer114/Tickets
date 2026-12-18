"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FolderGit2,
  GitBranch,
  GitCommit,
  GitPullRequest,
  Loader2,
  RefreshCw,
  Shield,
  Undo2,
  XCircle,
} from "lucide-react";
import { useToast } from "@/components/providers/ToastProvider";
import {
  githubApi,
  ticketApi,
  type ProjectRole,
  type ProvisioningStatus,
  type Ticket,
  type TicketGitHubIntegrationResponse,
} from "@/lib/api";
import { ApiError } from "@/lib/api-client";

const PERM_STATUS_META: Record<
  ProvisioningStatus,
  { label: string; badgeClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  ACTIVE: {
    label: "ACTIVE",
    badgeClass:
      "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20",
    icon: CheckCircle2,
  },
  PENDING: {
    label: "PENDING",
    badgeClass:
      "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20",
    icon: Loader2,
  },
  FAILED: {
    label: "FAILED",
    badgeClass:
      "bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/20",
    icon: XCircle,
  },
  REVOKED: {
    label: "REVOKED",
    badgeClass:
      "bg-zinc-500/10 text-zinc-700 dark:text-zinc-300 border-zinc-500/20",
    icon: AlertTriangle,
  },
  NOT_CONFIGURED: {
    label: "NOT_CONFIGURED",
    badgeClass:
      "bg-zinc-500/10 text-[var(--text-secondary)] border-[var(--border-subtle)]",
    icon: Shield,
  },
};

export function TicketGitHubSection({
  projectId,
  ticket,
  currentUserId,
  myRole,
  onChanged,
}: {
  projectId: string;
  ticket: Ticket;
  currentUserId: string;
  myRole: ProjectRole | null;
  onChanged: () => Promise<void> | void;
}) {
  const { toast } = useToast();
  const [data, setData] = useState<TicketGitHubIntegrationResponse | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [releasing, setReleasing] = useState(false);

  const loadGitHub = useCallback(async () => {
    try {
      const res = await githubApi.getTicketIntegration(projectId, ticket.id);
      setData(res);
    } catch {
      // handled gracefully
    } finally {
      setLoading(false);
    }
  }, [projectId, ticket.id]);

  useEffect(() => {
    void Promise.resolve().then(() => loadGitHub());
  }, [loadGitHub, ticket.assigneeId, ticket.status]);

  const canRetry =
    myRole === "TEAM_LEAD" ||
    myRole === "TEACHER" ||
    ticket.assigneeId === currentUserId;

  const canRelease =
    Boolean(ticket.assigneeId) &&
    (myRole === "TEAM_LEAD" || ticket.assigneeId === currentUserId);

  const handleRetrySync = async (enableBranch = false) => {
    setSyncing(true);
    try {
      const res = await githubApi.retryTicketGitHub(
        projectId,
        ticket.id,
        enableBranch
      );
      setData(res);
      toast({
        title: enableBranch ? "GitHub branch enabled" : "GitHub sync completed",
        description: "Branch and permission status refreshed.",
        variant: "info",
      });
      await onChanged();
    } catch (err) {
      toast({
        title: "GitHub sync failed",
        description: err instanceof ApiError ? err.message : "Try again.",
        variant: "error",
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleReleaseTicket = async () => {
    setReleasing(true);
    try {
      const res = await ticketApi.release(projectId, ticket.id);
      toast({
        title: `${ticket.key} released`,
        description:
          res.githubPermission?.status === "REVOKED"
            ? "Ticket unassigned and GitHub branch permission revoked."
            : "Ticket unassigned and returned to Available Tasks.",
        variant: "info",
      });
      window.dispatchEvent(new Event("notifications:refresh"));
      await loadGitHub();
      await onChanged();
    } catch (err) {
      toast({
        title: "Could not release ticket",
        description: err instanceof ApiError ? err.message : "Try again.",
        variant: "error",
      });
    } finally {
      setReleasing(false);
    }
  };

  if (loading) {
    return (
      <div className="border-t border-[var(--border-subtle)] pt-5">
        <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Loading GitHub branch, pull requests, and commits...
        </div>
      </div>
    );
  }

  const syncEnabled = data?.githubSyncEnabled ?? false;
  const branchEnabled = data?.githubBranchEnabled ?? true;
  const primaryLink = data?.branches?.[0] ?? null;
  const permStatus: ProvisioningStatus =
    primaryLink?.permissionStatus ?? "NOT_CONFIGURED";
  const branchStatus: ProvisioningStatus =
    primaryLink?.branch.provisioningStatus ?? "NOT_CONFIGURED";
  const permMeta = PERM_STATUS_META[permStatus];
  const branchMeta = PERM_STATUS_META[branchStatus];
  const PermIcon = permMeta.icon;
  const BranchIcon = branchMeta.icon;

  if (!syncEnabled || !branchEnabled) {
    return (
      <div className="space-y-3 border-t border-[var(--border-subtle)] pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
            <FolderGit2 className="h-4 w-4 text-[var(--text-muted)]" />
            {!syncEnabled ? "GitHub Sync Off" : "Git Branch Off for Ticket"}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canRelease && (
              <button
                type="button"
                disabled={releasing}
                onClick={handleReleaseTicket}
                className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-700 hover:bg-amber-500/20 disabled:opacity-50 dark:text-amber-300"
              >
                {releasing ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Undo2 className="h-3 w-3" />
                )}
                Release Ticket
              </button>
            )}
            {syncEnabled && !branchEnabled && canRetry && (
              <button
                type="button"
                disabled={syncing}
                onClick={() => handleRetrySync(true)}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)] disabled:opacity-50"
              >
                {syncing ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <GitBranch className="h-3 w-3" />
                )}
                Create Git Branch Now
              </button>
            )}
          </div>
        </div>
        <p className="text-[11px] text-[var(--text-muted)]">
          {!syncEnabled
            ? "GitHub synchronization is turned off for this project, so no ticket branch or PR tracking is required."
            : "Git branch creation was toggled off for this ticket."}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4 border-t border-[var(--border-subtle)] pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
          <FolderGit2 className="h-4 w-4 text-indigo-500" />
          GitHub Development Workflow
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canRelease && (
            <button
              type="button"
              disabled={releasing}
              onClick={handleReleaseTicket}
              className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-700 hover:bg-amber-500/20 disabled:opacity-50 dark:text-amber-300"
            >
              {releasing ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Undo2 className="h-3 w-3" />
              )}
              Release Ticket
            </button>
          )}
          {canRetry && (
            <button
              type="button"
              disabled={syncing}
              onClick={() => handleRetrySync(false)}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`}
              />
              Retry Sync
            </button>
          )}
        </div>
      </div>

      {/* Branch & Single-Writer Permission Card */}
      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5 text-xs space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
              <GitBranch className="h-3.5 w-3.5 text-indigo-500" />
              <span>Ticket Branch</span>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${branchMeta.badgeClass}`}
              >
                <BranchIcon
                  className={`h-2.5 w-2.5 ${branchStatus === "PENDING" ? "animate-spin" : ""}`}
                />
                {branchMeta.label}
              </span>
            </div>

            {primaryLink ? (
              <div className="flex flex-wrap items-center gap-2">
                {primaryLink.branch.url ? (
                  <a
                    href={primaryLink.branch.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 break-all font-mono text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    {primaryLink.branch.name}
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                ) : (
                  <span className="break-all font-mono font-semibold text-[var(--text-primary)]">
                    {primaryLink.branch.name}
                  </span>
                )}
                {primaryLink.branch.baseBranch && (
                  <span className="text-[11px] text-[var(--text-muted)]">
                    from <code>{primaryLink.branch.baseBranch}</code>
                  </span>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-[var(--text-muted)]">
                No GitHub branch provisioned yet. Ensure the project repository is connected and click Retry Sync.
              </p>
            )}
          </div>

          {primaryLink?.branch.repository && (
            <a
              href={
                primaryLink.branch.repository.htmlUrl ||
                `https://github.com/${primaryLink.branch.repository.fullName}`
              }
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-indigo-600"
            >
              {primaryLink.branch.repository.fullName}
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>

        {/* Assignee GitHub + Single-Writer Branch Permission */}
        <div className="border-t border-[var(--border-subtle)] pt-2.5 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--text-secondary)]">
              Branch Write Access
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${permMeta.badgeClass}`}
            >
              <PermIcon
                className={`h-2.5 w-2.5 ${permStatus === "PENDING" ? "animate-spin" : ""}`}
              />
              {permMeta.label}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="text-[var(--text-secondary)]">
              Assigned Developer GitHub:
            </span>
            {!ticket.assigneeId ? (
              <span className="text-[var(--text-muted)]">Unassigned</span>
            ) : data?.assigneeGitHub?.status === "CONNECTED" ? (
              <a
                href={`https://github.com/${data.assigneeGitHub.accountLogin}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)] hover:text-indigo-600"
              >
                @{data.assigneeGitHub.accountLogin}
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
            ) : (
              <span className="inline-flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400">
                Not linked
                {ticket.assigneeId === currentUserId && (
                  <Link
                    href="/settings?tab=integrations"
                    className="underline hover:text-indigo-600"
                  >
                    (Connect GitHub)
                  </Link>
                )}
              </span>
            )}
          </div>

          {(primaryLink?.permissionError || primaryLink?.branch.lastError) && (
            <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-800 dark:text-amber-300">
              {primaryLink.permissionError || primaryLink.branch.lastError}
            </div>
          )}
        </div>
      </div>

      {/* Pull Requests */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
          <GitPullRequest className="h-3.5 w-3.5 text-indigo-500" />
          Pull Requests ({data?.pullRequests.length ?? 0})
        </div>
        {!data || data.pullRequests.length === 0 ? (
          <p className="text-[11px] text-[var(--text-muted)]">
            No Pull Requests linked yet. Open a PR mentioning{" "}
            <code>{ticket.key}</code> or from the ticket branch.
          </p>
        ) : (
          <div className="space-y-2">
            {data.pullRequests.map((pr) => (
              <a
                key={pr.id}
                href={pr.url}
                target="_blank"
                rel="noreferrer"
                className="block rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs transition hover:border-indigo-500/40"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-[var(--text-primary)]">
                    #{pr.number} · {pr.title}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        pr.state === "MERGED"
                          ? "bg-purple-500/10 text-purple-600 dark:text-purple-400"
                          : pr.state === "OPEN"
                            ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                            : "bg-zinc-500/10 text-zinc-500"
                      }`}
                    >
                      {pr.state}
                    </span>
                    <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]">
                      {pr.reviewState.replaceAll("_", " ")}
                    </span>
                  </div>
                </div>
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  <code>{pr.sourceBranch}</code> → <code>{pr.targetBranch}</code>
                  {pr.authorLogin ? ` · by @${pr.authorLogin}` : ""}
                </p>
              </a>
            ))}
          </div>
        )}
      </div>

      {/* Commits */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
          <GitCommit className="h-3.5 w-3.5 text-indigo-500" />
          Commits ({data?.commits.length ?? 0})
        </div>
        {!data || data.commits.length === 0 ? (
          <p className="text-[11px] text-[var(--text-muted)]">
            No commits synchronized yet. Include <code>{ticket.key}: ...</code>{" "}
            in commit messages or push to the ticket branch.
          </p>
        ) : (
          <div className="space-y-1.5">
            {data.commits.slice(0, 8).map((commit) => (
              <a
                key={commit.id}
                href={commit.url}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs hover:border-indigo-500/40"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-[var(--text-primary)]">
                    {commit.message.split("\n")[0]}
                  </p>
                  <p className="text-[10px] text-[var(--text-muted)]">
                    {commit.authorLogin || commit.authorEmail || "Contributor"}
                    {commit.committedAt
                      ? ` · ${new Date(commit.committedAt).toLocaleString()}`
                      : ""}
                  </p>
                </div>
                <code className="shrink-0 rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                  {commit.sha.slice(0, 7)}
                </code>
              </a>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
