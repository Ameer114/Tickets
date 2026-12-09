"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  FolderGit2,
  GitBranch,
  Hand,
  Layers,
  Loader2,
  Search,
  Sparkles,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import {
  PriorityBadge,
  TicketStatusBadge,
  TicketTypeBadge,
} from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Modal } from "@/components/ui/Modal";
import { CardGridSkeleton } from "@/components/ui/Skeleton";
import {
  githubApi,
  memberApi,
  projectApi,
  ticketApi,
  type Project,
  type Ticket,
  type TicketGitHubIntegrationResponse,
} from "@/lib/api";
import { ApiError } from "@/lib/api-client";
import { canClaimAvailableTickets } from "@/lib/permissions";

type AvailableItem = {
  project: Project;
  ticket: Ticket;
  branchStatus?: string;
  branchName?: string | null;
};

type PostClaimState = {
  project: Project;
  ticket: Ticket;
  githubPermission?: {
    status: string;
    message?: string;
    error?: string;
  } | null;
  branchUrl?: string | null;
  branchName?: string | null;
};

export default function AvailableTasksPage() {
  const { user } = useAuth();
  const { toast } = useToast();

  const [items, setItems] = useState<AvailableItem[]>([]);
  const [devProjectCount, setDevProjectCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  // Developer GitHub connection status
  const [ghConnected, setGhConnected] = useState<boolean | null>(null);
  const [ghLogin, setGhLogin] = useState<string | null>(null);

  // Pre-claim confirmation & post-claim feedback modals
  const [confirmItem, setConfirmItem] = useState<AvailableItem | null>(null);
  const [confirmGitHub, setConfirmGitHub] =
    useState<TicketGitHubIntegrationResponse | null>(null);
  const [loadingConfirmGh, setLoadingConfirmGh] = useState(false);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [postClaim, setPostClaim] = useState<PostClaimState | null>(null);

  const loadAvailable = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const [projRes, myGhRes] = await Promise.all([
        projectApi.list(),
        githubApi.getMyConnection().catch(() => null),
      ]);

      if (myGhRes) {
        setGhConnected(myGhRes.connected);
        setGhLogin(myGhRes.connection?.accountLogin ?? null);
      }

      let devCount = 0;

      const results = await Promise.all(
        projRes.projects.map(async (proj) => {
          const memRes = await memberApi.list(proj.id).catch(() => null);
          const myRole =
            memRes?.members.find((m) => m.userId === user.id)?.role ?? null;
          if (!canClaimAvailableTickets(myRole)) return [] as AvailableItem[];
          devCount += 1;

          const [avail, projGh] = await Promise.all([
            ticketApi.listAvailable(proj.id),
            githubApi.getProjectIntegration(proj.id).catch(() => null),
          ]);

          return avail.tickets.map((ticket) => {
            const matchedBranch = projGh?.repository?.branches?.find((b) =>
              b.name.toLowerCase().startsWith(`${ticket.key.toLowerCase()}-`)
            );
            return {
              project: proj,
              ticket,
              branchStatus: projGh?.githubSyncEnabled
                ? matchedBranch?.provisioningStatus ?? "NOT_CONFIGURED"
                : "DISABLED",
              branchName: matchedBranch?.name ?? null,
            };
          });
        })
      );

      setDevProjectCount(devCount);
      setItems(results.flat());
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to load available tasks."
      );
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadAvailable();
    });
    return () => {
      active = false;
    };
  }, [loadAvailable]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      ({ project, ticket }) =>
        ticket.key.toLowerCase().includes(q) ||
        ticket.title.toLowerCase().includes(q) ||
        project.name.toLowerCase().includes(q) ||
        project.projectKey.toLowerCase().includes(q)
    );
  }, [items, search]);

  const openClaimConfirmation = async (item: AvailableItem) => {
    setConfirmItem(item);
    setConfirmGitHub(null);
    setLoadingConfirmGh(true);
    try {
      const gh = await githubApi.getTicketIntegration(
        item.project.id,
        item.ticket.id
      );
      setConfirmGitHub(gh);
    } catch {
      setConfirmGitHub(null);
    } finally {
      setLoadingConfirmGh(false);
    }
  };

  const handleConfirmClaim = async () => {
    if (!confirmItem) return;
    const { project, ticket } = confirmItem;
    setClaimingId(ticket.id);
    try {
      const res = await ticketApi.claim(project.id, ticket.id);
      const latestGh = await githubApi
        .getTicketIntegration(project.id, ticket.id)
        .catch(() => null);
      const primaryBranch = latestGh?.branches?.[0]?.branch;

      setConfirmItem(null);
      setPostClaim({
        project,
        ticket: res.ticket,
        githubPermission: res.githubPermission,
        branchUrl: primaryBranch?.url ?? null,
        branchName: primaryBranch?.name ?? confirmItem.branchName ?? null,
      });

      toast({
        title: `Claimed ${res.ticket.key}`,
        description: "The ticket has been added to My Tasks.",
        variant: "success",
      });
      window.dispatchEvent(new Event("notifications:refresh"));
      await loadAvailable();
    } catch (err) {
      toast({
        title:
          err instanceof ApiError && err.status === 409
            ? "Ticket already claimed"
            : "Failed to claim ticket",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
      setConfirmItem(null);
      await loadAvailable();
    } finally {
      setClaimingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Available Tasks
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Claim open tickets on desktop or mobile to get assigned and receive GitHub branch access.
          </p>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[var(--text-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search key, title, project..."
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2 pr-3 pl-9 text-xs text-[var(--text-primary)] focus:border-indigo-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Developer GitHub Account Status Banner */}
      {ghConnected === false && (
        <div className="flex flex-col gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="font-semibold text-amber-800 dark:text-amber-200">
                GitHub account not connected
              </p>
              <p className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                You can still claim tickets now, and branch write access will stay pending until you link your personal GitHub account via OAuth.
              </p>
            </div>
          </div>
          <Link
            href="/settings?tab=integrations"
            className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700"
          >
            <FolderGit2 className="h-3.5 w-3.5" />
            Connect GitHub
          </Link>
        </div>
      )}

      {ghConnected && ghLogin && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-4 py-2.5 text-xs">
          <span className="inline-flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4" />
            GitHub linked as <strong>@{ghLogin}</strong> — claiming a ticket will automatically provision branch push permissions.
          </span>
          <Link
            href="/tasks"
            className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline dark:text-indigo-400"
          >
            Go to My Tasks <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      {loading ? (
        <CardGridSkeleton count={6} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadAvailable} />
      ) : devProjectCount === 0 ? (
        <EmptyState
          icon={Sparkles}
          title="No project memberships"
          description="Join or create a project to view and claim unassigned tickets."
        />
      ) : filteredItems.length === 0 ? (
        <EmptyState
          icon={Sparkles}
          title="No matching unassigned tickets"
          description="All active tickets across your projects are currently assigned or filtered out."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredItems.map((item) => {
            const { project, ticket, branchStatus, branchName } = item;
            return (
              <div
                key={ticket.id}
                className="flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <Link
                      href={`/projects/${project.id}?tab=board&ticket=${ticket.id}`}
                      className="font-mono text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      {ticket.key}
                    </Link>
                    <PriorityBadge priority={ticket.priority} />
                  </div>

                  <h3 className="mt-2 text-sm font-semibold text-[var(--text-primary)]">
                    {ticket.title}
                  </h3>

                  {ticket.description && (
                    <p className="mt-1 line-clamp-2 text-xs text-[var(--text-secondary)]">
                      {ticket.description}
                    </p>
                  )}

                  <p className="mt-2 text-xs font-medium text-[var(--text-secondary)]">
                    {project.projectKey} · {project.name}
                  </p>

                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <TicketTypeBadge type={ticket.type} />
                    <TicketStatusBadge status={ticket.status} />
                    {ticket.feature && (
                      <span className="inline-flex items-center gap-1 rounded bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                        <Layers className="h-3 w-3" />
                        {ticket.feature.name}
                      </span>
                    )}
                  </div>

                  {item.project.githubSyncEnabled &&
                  ticket.githubBranchEnabled !== false ? (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--bg-subtle)] px-2.5 py-2 text-[11px]">
                      <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
                        <GitBranch className="h-3 w-3" />
                        {branchName ? (
                          <code className="max-w-[140px] truncate">{branchName}</code>
                        ) : (
                          "Branch status"
                        )}
                      </span>
                      <span className="font-semibold text-[var(--text-primary)]">
                        {branchStatus || "NOT_CONFIGURED"}
                      </span>
                    </div>
                  ) : (
                    <div className="mt-3 flex items-center justify-between rounded-lg bg-[var(--bg-subtle)] px-2.5 py-2 text-[11px] text-[var(--text-muted)]">
                      <span>
                        {!item.project.githubSyncEnabled
                          ? "Standard task (GitHub sync off)"
                          : "No Git branch configured"}
                      </span>
                    </div>
                  )}

                  <p className="mt-2.5 text-[11px] text-[var(--text-muted)]">
                    Creator:{" "}
                    {ticket.createdBy?.name || ticket.createdBy?.email || "Member"}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={claimingId === ticket.id}
                  onClick={() => openClaimConfirmation(item)}
                  className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Hand className="h-4 w-4" />
                  Claim Ticket
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Pre-Claim Confirmation Modal (Mobile-friendly) */}
      <Modal
        open={Boolean(confirmItem)}
        onClose={() => !claimingId && setConfirmItem(null)}
        title={
          confirmItem
            ? `Claim ${confirmItem.ticket.key}?`
            : "Claim Ticket"
        }
        description="Review task details and GitHub provisioning state before confirming."
      >
        {confirmItem && (
          <div className="space-y-4 text-xs">
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                  {confirmItem.ticket.key}
                </span>
                <PriorityBadge priority={confirmItem.ticket.priority} />
              </div>
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {confirmItem.ticket.title}
              </p>
              <p className="text-[var(--text-secondary)]">
                Project: {confirmItem.project.projectKey} ·{" "}
                {confirmItem.project.name}
              </p>
              {confirmItem.ticket.description && (
                <p className="pt-1 text-[var(--text-secondary)]">
                  {confirmItem.ticket.description}
                </p>
              )}
            </div>

            {confirmItem.project.githubSyncEnabled &&
            confirmItem.ticket.githubBranchEnabled !== false ? (
              <>
                <div className="rounded-lg border border-[var(--border-subtle)] p-3.5 space-y-2">
                  <p className="font-semibold text-[var(--text-primary)]">
                    GitHub Provisioning Check
                  </p>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-secondary)]">
                      Your GitHub Account
                    </span>
                    {ghConnected && ghLogin ? (
                      <span className="font-medium text-emerald-600 dark:text-emerald-400">
                        Connected (@{ghLogin})
                      </span>
                    ) : (
                      <span className="font-medium text-amber-600 dark:text-amber-400">
                        Not linked (Access will be Pending)
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-secondary)]">
                      Ticket Branch
                    </span>
                    {loadingConfirmGh ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--text-muted)]" />
                    ) : confirmGitHub?.branches?.[0] ? (
                      <span className="font-mono text-[var(--text-primary)]">
                        {confirmGitHub.branches[0].branch.name} (
                        {confirmGitHub.branches[0].branch.provisioningStatus})
                      </span>
                    ) : (
                      <span className="text-[var(--text-muted)]">
                        Will be created/retried when repo is active
                      </span>
                    )}
                  </div>
                </div>

                {!ghConnected && (
                  <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-800 dark:text-amber-300">
                    Your claim will succeed immediately in Neon, but GitHub push permission requires connecting your GitHub account in Settings → Integrations.
                  </p>
                )}
              </>
            ) : (
              <p className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3 text-[11px] text-[var(--text-secondary)]">
                GitHub Sync is off for this project — claiming assigns the task directly to you without creating or modifying GitHub branches.
              </p>
            )}

            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={Boolean(claimingId)}
                onClick={() => setConfirmItem(null)}
                className="min-h-[40px] rounded-lg border border-[var(--border-subtle)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(claimingId)}
                onClick={handleConfirmClaim}
                className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {claimingId && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Confirm & Claim Ticket
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Post-Claim Confirmation Sheet */}
      <Modal
        open={Boolean(postClaim)}
        onClose={() => setPostClaim(null)}
        title={
          postClaim ? `${postClaim.ticket.key} Claimed` : "Ticket Claimed"
        }
        description="Your ticket assignment is confirmed and saved to My Tasks."
      >
        {postClaim && (
          <div className="space-y-4 text-xs">
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-emerald-800 dark:text-emerald-200">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                Assigned to you: {postClaim.ticket.title}
              </div>
            </div>

            {postClaim.project.githubSyncEnabled &&
            postClaim.ticket.githubBranchEnabled !== false ? (
              <div className="rounded-lg border border-[var(--border-subtle)] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-secondary)]">
                    GitHub Branch
                  </span>
                  {postClaim.branchUrl && postClaim.branchName ? (
                    <a
                      href={postClaim.branchUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      {postClaim.branchName}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : (
                    <span className="font-mono text-[var(--text-primary)]">
                      {postClaim.branchName || "Pending repo setup"}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-secondary)]">
                    Branch Permission Status
                  </span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {postClaim.githubPermission?.status || "PENDING"}
                  </span>
                </div>

                {(postClaim.githubPermission?.message ||
                  postClaim.githubPermission?.error) && (
                  <p className="rounded bg-[var(--bg-subtle)] p-2 text-[11px] text-[var(--text-secondary)]">
                    {postClaim.githubPermission.error ||
                      postClaim.githubPermission.message}
                  </p>
                )}
              </div>
            ) : (
              <p className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3 text-[11px] text-[var(--text-secondary)]">
                GitHub Sync is off for this project — no GitHub branch or permissions were modified.
              </p>
            )}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              {postClaim.project.githubSyncEnabled && !ghConnected && (
                <Link
                  href="/settings?tab=integrations"
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                >
                  <FolderGit2 className="h-3.5 w-3.5" />
                  Connect GitHub
                </Link>
              )}
              <Link
                href="/tasks"
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Open My Tasks
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
