"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, Mail, X } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { ProjectRoleBadge, RequestStatusBadge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { TableSkeleton } from "@/components/ui/Skeleton";
import {
  ASSIGNABLE_PROJECT_ROLES,
  invitationApi,
  memberApi,
  projectApi,
  type AssignableProjectRole,
  type Project,
  type ProjectInvitation,
} from "@/lib/api";
import { ApiError } from "@/lib/api-client";
import { canManageInvitationsAndJoinRequests } from "@/lib/permissions";

export default function InvitationsPage() {
  const { user } = useAuth();
  const { toast } = useToast();

  const [received, setReceived] = useState<ProjectInvitation[]>([]);
  const [leadProjects, setLeadProjects] = useState<Project[]>([]);
  const [selectedLeadProjectId, setSelectedLeadProjectId] = useState("");
  const [sentInvitations, setSentInvitations] = useState<ProjectInvitation[]>(
    []
  );
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] =
    useState<AssignableProjectRole>("DEVELOPER");
  const [sending, setSending] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSentForProject = useCallback(async (projectId: string) => {
    if (!projectId) {
      setSentInvitations([]);
      return;
    }
    const res = await invitationApi.listForProject(projectId);
    setSentInvitations(res.invitations);
  }, []);

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const [mineRes, projRes] = await Promise.all([
        invitationApi.listMine(),
        projectApi.list(),
      ]);
      setReceived(mineRes.invitations);

      const leadList: Project[] = [];
      await Promise.all(
        projRes.projects.map(async (p) => {
          const mem = await memberApi.list(p.id).catch(() => null);
          const role =
            mem?.members.find((m) => m.userId === user.id)?.role ?? null;
          if (canManageInvitationsAndJoinRequests(role)) {
            leadList.push(p);
          }
        })
      );
      setLeadProjects(leadList);
      if (leadList.length > 0) {
        const firstId = selectedLeadProjectId || leadList[0].id;
        setSelectedLeadProjectId(firstId);
        await loadSentForProject(firstId);
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load invitations."
      );
    } finally {
      setLoading(false);
    }
  }, [user, selectedLeadProjectId, loadSentForProject]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadAll();
    });
    return () => {
      active = false;
    };
  }, [loadAll]);

  const handleRespond = async (
    invitationId: string,
    decision: "ACCEPTED" | "REJECTED"
  ) => {
    try {
      await invitationApi.respond(invitationId, decision);
      toast({
        title: `Invitation ${decision.toLowerCase()}`,
        variant: "success",
      });
      await loadAll();
    } catch (err) {
      toast({
        title: "Failed to respond",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    }
  };

  const handleCreateInvitation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLeadProjectId) return;
    setSending(true);
    try {
      await invitationApi.createForProject(selectedLeadProjectId, {
        email: inviteEmail,
        role: inviteRole,
      });
      toast({ title: "Invitation sent", variant: "success" });
      setInviteEmail("");
      await loadSentForProject(selectedLeadProjectId);
    } catch (err) {
      toast({
        title: "Failed to send invitation",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          Invitations
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Review pending project invitations sent to your email or dispatch new
          invitations for projects you lead.
        </p>
      </div>

      {loading ? (
        <TableSkeleton rows={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadAll} />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Received Invitations */}
          <section className="space-y-3 lg:col-span-6">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Received Invitations ({received.length})
            </h2>

            {received.length === 0 ? (
              <EmptyState
                icon={Mail}
                title="No pending invitations"
                description="Invitations sent to your registered email address will appear here."
              />
            ) : (
              <div className="space-y-3">
                {received.map((inv) => (
                  <div
                    key={inv.id}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                            {inv.project?.projectKey}
                          </span>
                          <span className="text-sm font-semibold text-[var(--text-primary)]">
                            {inv.project?.name}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[var(--text-secondary)]">
                          Invited by {inv.invitedBy?.name || "Team Lead"} ·
                          Expires{" "}
                          {new Date(inv.expiresAt).toLocaleDateString()}
                        </p>
                      </div>
                      <ProjectRoleBadge role={inv.role} />
                    </div>

                    <div className="mt-4 flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleRespond(inv.id, "ACCEPTED")}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRespond(inv.id, "REJECTED")}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                      >
                        <X className="h-3.5 w-3.5" />
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Team Lead Sent Invitations */}
          <section className="space-y-3 lg:col-span-6">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Manage Project Invitations (Team Lead)
              </h2>
              {leadProjects.length > 0 && (
                <select
                  value={selectedLeadProjectId}
                  onChange={(e) => {
                    setSelectedLeadProjectId(e.target.value);
                    loadSentForProject(e.target.value);
                  }}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs"
                >
                  {leadProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.projectKey} · {p.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {leadProjects.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-subtle)] p-6 text-center text-xs text-[var(--text-muted)]">
                You are not a Team Lead in any project. Only Team Leads can
                create and inspect project invitations.
              </div>
            ) : (
              <div className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <form
                  onSubmit={handleCreateInvitation}
                  className="flex flex-wrap gap-2"
                >
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="teammate@company.com"
                    className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs"
                  />
                  <select
                    value={inviteRole}
                    onChange={(e) =>
                      setInviteRole(e.target.value as AssignableProjectRole)
                    }
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
                  >
                    {ASSIGNABLE_PROJECT_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={sending}
                    className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {sending ? "Sending..." : "Send Invite"}
                  </button>
                </form>

                {sentInvitations.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    No invitations sent for this project yet.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)]">
                    {sentInvitations.map((inv) => (
                      <div
                        key={inv.id}
                        className="flex items-center justify-between py-2.5 text-xs"
                      >
                        <div>
                          <p className="font-medium text-[var(--text-primary)]">
                            {inv.email}
                          </p>
                          <p className="text-[11px] text-[var(--text-muted)]">
                            {inv.role} · Expires{" "}
                            {new Date(inv.expiresAt).toLocaleDateString()}
                          </p>
                        </div>
                        <RequestStatusBadge status={inv.status} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
