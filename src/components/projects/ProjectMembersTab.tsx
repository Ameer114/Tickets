"use client";

import React, { useMemo, useState } from "react";
import { Mail, Search, Trash2, UserPlus, Users } from "lucide-react";
import { useToast } from "@/components/providers/ToastProvider";
import { ProjectRoleBadge, RequestStatusBadge } from "@/components/ui/Badge";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import {
  ASSIGNABLE_PROJECT_ROLES,
  invitationApi,
  joinRequestApi,
  memberApi,
  PROJECT_ROLES,
  type AssignableProjectRole,
  type ProjectInvitation,
  type ProjectJoinRequest,
  type ProjectMember,
  type ProjectRole,
} from "@/lib/api";
import { ApiError } from "@/lib/api-client";
import {
  canManageInvitationsAndJoinRequests,
  canManageProjectMembers,
} from "@/lib/permissions";

type ProjectMembersTabProps = {
  projectId: string;
  myRole: ProjectRole | null;
  members: ProjectMember[];
  invitations: ProjectInvitation[];
  joinRequests: ProjectJoinRequest[];
  onRefresh: () => void;
};

export function ProjectMembersTab({
  projectId,
  myRole,
  members,
  invitations,
  joinRequests,
  onRefresh,
}: ProjectMembersTabProps) {
  const { toast } = useToast();
  const canManage = canManageProjectMembers(myRole);
  const canManageAccess = canManageInvitationsAndJoinRequests(myRole);

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<ProjectRole | "ALL">("ALL");

  // Add existing user
  const [addEmail, setAddEmail] = useState("");
  const [addRole, setAddRole] = useState<AssignableProjectRole>("DEVELOPER");
  const [adding, setAdding] = useState(false);

  // Send invitation
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] =
    useState<AssignableProjectRole>("DEVELOPER");
  const [inviting, setInviting] = useState(false);

  // Remove confirmation
  const [removeTarget, setRemoveTarget] = useState<ProjectMember | null>(null);
  const [removing, setRemoving] = useState(false);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((m) => {
      if (roleFilter !== "ALL" && m.role !== roleFilter) return false;
      if (
        q &&
        !(m.user.name ?? "").toLowerCase().includes(q) &&
        !(m.user.email ?? "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [members, search, roleFilter]);

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdding(true);
    try {
      await memberApi.add(projectId, { email: addEmail, role: addRole });
      toast({ title: "Member added", variant: "success" });
      setAddEmail("");
      onRefresh();
    } catch (err) {
      toast({
        title: "Failed to add member",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    } finally {
      setAdding(false);
    }
  };

  const handleRoleChange = async (
    memberId: string,
    role: AssignableProjectRole
  ) => {
    try {
      await memberApi.updateRole(projectId, memberId, role);
      toast({ title: "Project role updated", variant: "success" });
      onRefresh();
    } catch (err) {
      toast({
        title: "Failed to update role",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    }
  };

  const handleRemove = async () => {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      await memberApi.remove(projectId, removeTarget.id);
      toast({ title: "Member removed", variant: "success" });
      setRemoveTarget(null);
      onRefresh();
    } catch (err) {
      toast({
        title: "Failed to remove member",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    } finally {
      setRemoving(false);
    }
  };

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviting(true);
    try {
      await invitationApi.createForProject(projectId, {
        email: inviteEmail,
        role: inviteRole,
      });
      toast({ title: "Invitation sent", variant: "success" });
      setInviteEmail("");
      onRefresh();
    } catch (err) {
      toast({
        title: "Failed to send invitation",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    } finally {
      setInviting(false);
    }
  };

  const handleReviewRequest = async (
    requestId: string,
    decision: "APPROVED" | "REJECTED"
  ) => {
    try {
      await joinRequestApi.review(projectId, requestId, decision);
      toast({
        title: `Join request ${decision.toLowerCase()}`,
        variant: "success",
      });
      onRefresh();
    } catch (err) {
      toast({
        title: "Failed to review join request",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Members Filter & Add Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5">
            <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search members..."
              className="bg-transparent text-xs text-[var(--text-primary)] focus:outline-none"
            />
          </div>
          <select
            value={roleFilter}
            onChange={(e) =>
              setRoleFilter(e.target.value as ProjectRole | "ALL")
            }
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs"
          >
            <option value="ALL">All Project Roles</option>
            {PROJECT_ROLES.map((r) => (
              <option key={r} value={r}>
                {r.replace("_", " ")}
              </option>
            ))}
          </select>
        </div>

        {canManage && (
          <form
            onSubmit={handleAddMember}
            className="flex flex-wrap items-center gap-2"
          >
            <input
              type="email"
              required
              value={addEmail}
              onChange={(e) => setAddEmail(e.target.value)}
              placeholder="Add registered user email..."
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs"
            />
            <select
              value={addRole}
              onChange={(e) =>
                setAddRole(e.target.value as AssignableProjectRole)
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
              disabled={adding}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <UserPlus className="h-3.5 w-3.5" />
              {adding ? "Adding..." : "Add Member"}
            </button>
          </form>
        )}
      </div>

      {/* Members Table */}
      {filteredMembers.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No members match your filter"
          description="Adjust your search or role filter."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
              <tr>
                <th className="px-4 py-3 font-semibold">Member</th>
                <th className="px-4 py-3 font-semibold">Email</th>
                <th className="px-4 py-3 font-semibold">Project Role</th>
                <th className="px-4 py-3 font-semibold">Active Tickets</th>
                <th className="px-4 py-3 font-semibold">Workload</th>
                <th className="px-4 py-3 font-semibold">Joined Date</th>
                {canManage && (
                  <th className="px-4 py-3 text-right font-semibold">Actions</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {filteredMembers.map((m) => (
                <tr key={m.id}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-100 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                        {(m.user.name || m.user.email || "U")
                          .charAt(0)
                          .toUpperCase()}
                      </span>
                      <span className="font-medium text-[var(--text-primary)]">
                        {m.user.name || "Unnamed User"}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-[var(--text-secondary)]">
                    {m.user.email}
                  </td>
                  <td className="px-4 py-3">
                    {canManage && m.role !== "TEAM_LEAD" ? (
                      <select
                        value={m.role}
                        onChange={(e) =>
                          handleRoleChange(
                            m.id,
                            e.target.value as AssignableProjectRole
                          )
                        }
                        className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs"
                      >
                        {ASSIGNABLE_PROJECT_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <ProjectRoleBadge role={m.role} />
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-[var(--text-primary)]">
                    {m.activeTicketCount ?? 0}
                  </td>
                  <td className="px-4 py-3">
                    {m.role === "DEVELOPER" ? (
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          m.workloadLevel === "High"
                            ? "bg-red-500/10 text-red-700 dark:text-red-400"
                            : m.workloadLevel === "Medium"
                              ? "bg-amber-500/10 text-amber-700 dark:text-amber-400"
                              : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                        }`}
                      >
                        {m.workloadLevel ?? "Low"}
                      </span>
                    ) : (
                      <span className="text-[11px] text-[var(--text-muted)]">
                        — (Not in pool)
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-[var(--text-muted)]">
                    {new Date(m.joinedAt).toLocaleDateString()}
                  </td>
                  {canManage && (
                    <td className="px-4 py-3 text-right">
                      {m.role !== "TEAM_LEAD" && (
                        <button
                          type="button"
                          onClick={() => setRemoveTarget(m)}
                          className="rounded border border-[var(--border-subtle)] p-1 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                          title="Remove member"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Team Lead Invitations & Join Requests Panels */}
      {canManageAccess && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Project Invitations */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="mb-3 flex items-center gap-2">
              <Mail className="h-4 w-4 text-indigo-500" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Sent Project Invitations ({invitations.length})
              </h3>
            </div>

            <form
              onSubmit={handleSendInvite}
              className="mb-4 flex flex-wrap gap-2"
            >
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="Invite user by email..."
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
                disabled={inviting}
                className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {inviting ? "Sending..." : "Invite"}
              </button>
            </form>

            {invitations.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                No invitations sent for this project yet.
              </p>
            ) : (
              <div className="max-h-64 space-y-2 overflow-y-auto">
                {invitations.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-medium text-[var(--text-primary)]">
                        {inv.email}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Role: {inv.role} · Expires{" "}
                        {new Date(inv.expiresAt).toLocaleDateString()}
                      </p>
                    </div>
                    <RequestStatusBadge status={inv.status} />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Join Requests */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Incoming Join Requests ({joinRequests.length})
              </h3>
            </div>

            {joinRequests.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                No join requests received for this project.
              </p>
            ) : (
              <div className="max-h-72 space-y-2.5 overflow-y-auto">
                {joinRequests.map((req) => (
                  <div
                    key={req.id}
                    className="rounded-lg border border-[var(--border-subtle)] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-[var(--text-primary)]">
                          {req.user.name || req.user.email}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {req.user.email}
                        </p>
                      </div>
                      <RequestStatusBadge status={req.status} />
                    </div>
                    {req.message && (
                      <p className="mt-2 rounded bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)]">
                        {req.message}
                      </p>
                    )}
                    {req.status === "PENDING" && (
                      <div className="mt-2.5 flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleReviewRequest(req.id, "APPROVED")}
                          className="rounded-md bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReviewRequest(req.id, "REJECTED")}
                          className="rounded-md border border-[var(--border-subtle)] px-3 py-1 text-[11px] font-medium text-red-600 hover:bg-red-50 dark:text-red-400"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        onConfirm={handleRemove}
        title={`Remove ${removeTarget?.user.name || removeTarget?.user.email || "member"}?`}
        description="They will lose access to this project immediately."
        confirmLabel="Remove member"
        variant="danger"
        loading={removing}
      />
    </div>
  );
}
