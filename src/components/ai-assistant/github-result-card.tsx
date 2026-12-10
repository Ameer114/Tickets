"use client";

import React from "react";
import {
  ExternalLink,
  FolderGit2,
  GitBranch,
  GitCommit,
  GitPullRequest,
} from "lucide-react";

export function GitHubResultCard({
  data,
}: {
  cardType: string;
  data: Record<string, unknown>;
}) {
  const kind = String(data.kind ?? "");

  if (kind === "connection") {
    const connected = Boolean(data.userConnected);
    const login = data.accountLogin ? `@${String(data.accountLogin)}` : "Not linked";
    const platformStatus = String(data.platformStatus ?? "DISCONNECTED");

    return (
      <div className="mt-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FolderGit2 className="h-4 w-4 text-[var(--text-primary)]" />
            <div>
              <p className="font-semibold text-[var(--text-primary)]">{login}</p>
              <p className="text-[10px] text-[var(--text-muted)]">
                Platform App: {platformStatus}
              </p>
            </div>
          </div>
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
              connected
                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                : "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
            }`}
          >
            {connected ? "Connected" : "Disconnected"}
          </span>
        </div>
      </div>
    );
  }

  if (kind === "repository") {
    const repo = data.repository as
      | {
          fullName: string;
          htmlUrl?: string | null;
          defaultBranch: string;
          visibility: string;
          provisioningStatus: string;
        }
      | null
      | undefined;

    if (!repo) return null;

    return (
      <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
            <span className="truncate font-semibold text-[var(--text-primary)]">
              {repo.fullName}
            </span>
          </div>
          <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">
            {repo.visibility} · {repo.defaultBranch} · {repo.provisioningStatus}
          </p>
        </div>
        {repo.htmlUrl && (
          <a
            href={repo.htmlUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-indigo-600 hover:bg-[var(--bg-subtle)] dark:text-indigo-400"
          >
            GitHub <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>
    );
  }

  if (kind === "branches") {
    const branches = Array.isArray(data.branches)
      ? (data.branches as Array<{
          branchName: string;
          baseBranch?: string | null;
          branchUrl?: string | null;
          permissionStatus: string;
        }>)
      : [];
    if (branches.length === 0) return null;

    return (
      <div className="mt-2 space-y-1.5">
        {branches.map((b) => (
          <div
            key={b.branchName}
            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 text-xs"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-mono text-[11px] font-medium text-[var(--text-primary)]">
                <GitBranch className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                <span className="truncate">{b.branchName}</span>
              </div>
              <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                Base: {b.baseBranch || "main"} · Write permission:{" "}
                {b.permissionStatus}
              </p>
            </div>
            {b.branchUrl && (
              <a
                href={b.branchUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center gap-1 text-[11px] text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Open <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        ))}
      </div>
    );
  }

  if (kind === "pull_requests") {
    const prs = Array.isArray(data.pullRequests)
      ? (data.pullRequests as Array<{
          id: string;
          prNumber: number;
          title: string;
          htmlUrl: string;
          state: string;
          reviewStatus: string;
        }>)
      : [];
    if (prs.length === 0) return null;

    return (
      <div className="mt-2 space-y-1.5">
        {prs.map((pr) => (
          <a
            key={pr.id}
            href={pr.htmlUrl}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 text-xs transition hover:border-indigo-400/60"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <GitPullRequest className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  #{pr.prNumber}
                </span>
                <span className="truncate font-medium text-[var(--text-primary)]">
                  {pr.title}
                </span>
              </div>
              <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                State: {pr.state} · Review: {pr.reviewStatus}
              </p>
            </div>
            <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
          </a>
        ))}
      </div>
    );
  }

  if (kind === "commits") {
    const commits = Array.isArray(data.commits)
      ? (data.commits as Array<{
          sha: string;
          message: string;
          authorLogin?: string | null;
          htmlUrl: string;
        }>)
      : [];
    if (commits.length === 0) return null;

    return (
      <div className="mt-2 space-y-1">
        {commits.slice(0, 6).map((c) => (
          <a
            key={c.sha}
            href={c.htmlUrl}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs hover:bg-[var(--bg-subtle)]/60"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <GitCommit className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              <span className="font-mono text-[10px] text-indigo-500">
                {c.sha.slice(0, 7)}
              </span>
              <span className="truncate text-[var(--text-primary)]">
                {c.message}
              </span>
            </div>
            <span className="shrink-0 text-[10px] text-[var(--text-muted)]">
              {c.authorLogin ?? ""}
            </span>
          </a>
        ))}
      </div>
    );
  }

  return null;
}
