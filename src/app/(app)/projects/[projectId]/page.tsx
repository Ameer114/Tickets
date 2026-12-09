"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  Copy,
  Kanban,
  Layers,
  LayoutDashboard,
  List,
  Loader2,
  Plus,
  Settings,
  Sparkles,
  Tag,
  Trash2,
  Users,
} from "lucide-react";
import { CreateTicketModal } from "@/components/projects/CreateTicketModal";
import { KanbanBoard } from "@/components/projects/KanbanBoard";
import { ProjectFeaturesTab } from "@/components/projects/ProjectFeaturesTab";
import { ProjectGitHubSection } from "@/components/projects/ProjectGitHubSection";
import { ProjectLabelsTab } from "@/components/projects/ProjectLabelsTab";
import { ProjectMembersTab } from "@/components/projects/ProjectMembersTab";
import { TicketDetailDrawer } from "@/components/projects/TicketDetailDrawer";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import {
  PriorityBadge,
  ProjectRoleBadge,
  ProjectStatusBadge,
  TICKET_STATUS_LABEL,
  TicketStatusBadge,
  TicketTypeBadge,
} from "@/components/ui/Badge";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton, TableSkeleton } from "@/components/ui/Skeleton";
import {
  featureApi,
  invitationApi,
  joinRequestApi,
  labelApi,
  memberApi,
  projectApi,
  ticketApi,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  type Feature,
  type Label,
  type Project,
  type ProjectInvitation,
  type ProjectJoinRequest,
  type ProjectMember,
  type ProjectRole,
  type Ticket,
  type TicketActivity,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/api";
import { ApiError } from "@/lib/api-client";
import {
  canChangeTicketAssignee,
  canCreateTickets,
  canDeleteProject,
  canManageInvitationsAndJoinRequests,
} from "@/lib/permissions";

type WorkspaceTab =
  | "overview"
  | "board"
  | "backlog"
  | "features"
  | "members"
  | "labels"
  | "activity"
  | "settings";

const TABS: Array<{
  id: WorkspaceTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "board", label: "Board", icon: Kanban },
  { id: "backlog", label: "Backlog", icon: List },
  { id: "features", label: "Features", icon: Layers },
  { id: "members", label: "Members", icon: Users },
  { id: "labels", label: "Labels", icon: Tag },
  { id: "activity", label: "Activity", icon: Activity },
  { id: "settings", label: "Settings", icon: Settings },
];

export default function ProjectWorkspacePage() {
  const params = useParams<{ projectId: string }>();
  const projectId = params.projectId;
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user } = useAuth();
  const { toast } = useToast();

  const initialTab = (searchParams.get("tab") as WorkspaceTab) || "overview";
  const initialTicket = searchParams.get("ticket");

  const [activeTab, setActiveTab] = useState<WorkspaceTab>(
    TABS.some((t) => t.id === initialTab) ? initialTab : "overview"
  );
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(
    initialTicket
  );

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [project, setProject] = useState<Project | null>(null);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [features, setFeatures] = useState<Feature[]>([]);
  const [labels, setLabels] = useState<Label[]>([]);
  const [ticketLabelsMap, setTicketLabelsMap] = useState<
    Record<string, Label[]>
  >({});
  const [invitations, setInvitations] = useState<ProjectInvitation[]>([]);
  const [joinRequests, setJoinRequests] = useState<ProjectJoinRequest[]>([]);
  const [activities, setActivities] = useState<TicketActivity[]>([]);

  // Modals & Backlog filters
  const [createTicketOpen, setCreateTicketOpen] = useState(false);
  const [backlogSearch, setBacklogSearch] = useState("");
  const [backlogStatus, setBacklogStatus] = useState<TicketStatus | "ALL">(
    "ALL"
  );
  const [backlogPriority, setBacklogPriority] = useState<
    TicketPriority | "ALL"
  >("ALL");

  // Settings tab state
  const [settingsName, setSettingsName] = useState("");
  const [settingsDesc, setSettingsDesc] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingProject, setDeletingProject] = useState(false);
  const [backlogAutoAssigningId, setBacklogAutoAssigningId] = useState<
    string | null
  >(null);

  const handleBacklogAutoAssign = async (
    e: React.MouseEvent,
    t: Ticket
  ) => {
    e.stopPropagation();
    if (backlogAutoAssigningId) return;
    setBacklogAutoAssigningId(t.id);
    try {
      const res = await ticketApi.autoAssign(projectId, t.id);
      const devLabel =
        res.selectedDeveloper.name ||
        res.selectedDeveloper.email ||
        "Developer";
      toast({
        title: `Assigned to: ${devLabel}`,
        description: `${t.key} auto-assigned based on current workload.`,
        variant: "success",
      });
      await loadWorkspace();
      window.dispatchEvent(new Event("notifications:refresh"));
    } catch (err) {
      toast({
        title:
          err instanceof ApiError && err.status === 409
            ? "Ticket already assigned"
            : "Auto-assign failed",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
      await loadWorkspace();
    } finally {
      setBacklogAutoAssigningId(null);
    }
  };

  const loadWorkspace = useCallback(async () => {
    setError(null);
    try {
      const [projRes, memRes, tixRes, featRes, lblRes] = await Promise.all([
        projectApi.get(projectId),
        memberApi.list(projectId),
        ticketApi.list(projectId),
        featureApi.list(projectId),
        labelApi.list(projectId),
      ]);

      setProject(projRes.project);
      setSettingsName(projRes.project.name);
      setSettingsDesc(projRes.project.description ?? "");
      setMembers(memRes.members);
      setTickets(tixRes.tickets);
      setFeatures(featRes.features);
      setLabels(lblRes.labels);

      const role: ProjectRole | null =
        memRes.members.find((m) => m.userId === user?.id)?.role ?? null;

      if (canManageInvitationsAndJoinRequests(role)) {
        const [invRes, jrRes] = await Promise.all([
          invitationApi.listForProject(projectId),
          joinRequestApi.listForProject(projectId),
        ]);
        setInvitations(invRes.invitations);
        setJoinRequests(jrRes.joinRequests);
      } else {
        setInvitations([]);
        setJoinRequests([]);
      }

      // Fetch real labels per ticket so Board & Backlog show real tags
      const lblPairs = await Promise.all(
        tixRes.tickets.slice(0, 40).map(async (t) => {
          try {
            const res = await labelApi.listForTicket(projectId, t.id);
            return [t.id, res.labels] as const;
          } catch {
            return [t.id, [] as Label[]] as const;
          }
        })
      );
      setTicketLabelsMap(Object.fromEntries(lblPairs));

      // Aggregate real ticket activities chronologically
      const actLists = await Promise.all(
        tixRes.tickets.slice(0, 20).map((t) =>
          ticketApi
            .listActivities(projectId, t.id)
            .then((r) => r.activities)
            .catch(() => [] as TicketActivity[])
        )
      );
      setActivities(
        actLists
          .flat()
          .sort(
            (a, b) =>
              new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          )
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load project."
      );
    } finally {
      setLoading(false);
    }
  }, [projectId, user?.id]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadWorkspace();
    });
    return () => {
      active = false;
    };
  }, [loadWorkspace]);

  const myRole: ProjectRole | null = useMemo(() => {
    if (!user) return null;
    return members.find((m) => m.userId === user.id)?.role ?? null;
  }, [members, user]);

  const filteredBacklog = useMemo(() => {
    const q = backlogSearch.trim().toLowerCase();
    return tickets.filter((t) => {
      if (backlogStatus !== "ALL" && t.status !== backlogStatus) return false;
      if (backlogPriority !== "ALL" && t.priority !== backlogPriority)
        return false;
      if (
        q &&
        !t.key.toLowerCase().includes(q) &&
        !t.title.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [tickets, backlogSearch, backlogStatus, backlogPriority]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await projectApi.update(projectId, {
        name: settingsName,
        description: settingsDesc.trim() ? settingsDesc : null,
      });
      setProject(res.project);
      toast({ title: "Project settings saved", variant: "success" });
    } catch (err) {
      toast({
        title: "Failed to save settings",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDeleteProject = async () => {
    setDeletingProject(true);
    try {
      await projectApi.delete(projectId);
      toast({ title: "Project deleted", variant: "success" });
      router.replace("/projects");
    } catch (err) {
      toast({
        title: "Failed to delete project",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    } finally {
      setDeletingProject(false);
      setDeleteDialogOpen(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-14 w-80" />
        <Skeleton className="h-10 w-full" />
        <TableSkeleton rows={6} />
      </div>
    );
  }

  if (error || !project) {
    return (
      <ErrorState
        message={error ?? "Project not found."}
        onRetry={loadWorkspace}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Project Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="rounded-md bg-indigo-50 px-2.5 py-1 font-mono text-xs font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
              {project.projectKey}
            </span>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              {project.name}
            </h1>
            <ProjectStatusBadge status={project.status} />
            {myRole && <ProjectRoleBadge role={myRole} />}
          </div>
          {project.description && (
            <p className="mt-1.5 max-w-2xl text-sm text-[var(--text-secondary)]">
              {project.description}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(project.id);
              toast({ title: "Project ID copied", variant: "info" });
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
          >
            <Copy className="h-3.5 w-3.5" />
            Copy ID
          </button>
          {canCreateTickets(myRole) && (
            <button
              type="button"
              onClick={() => setCreateTicketOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" />
              Create Ticket
            </button>
          )}
        </div>
      </div>

      {/* Tabs Navigation */}
      <div className="flex gap-1 overflow-x-auto border-b border-[var(--border-subtle)]">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-medium transition ${
                active
                  ? "border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400"
                  : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {activeTab === "overview" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-8">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <p className="text-xs text-[var(--text-secondary)]">Tickets</p>
                <p className="mt-1 text-xl font-semibold">{tickets.length}</p>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <p className="text-xs text-[var(--text-secondary)]">Done</p>
                <p className="mt-1 text-xl font-semibold text-emerald-600">
                  {tickets.filter((t) => t.status === "DONE").length}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <p className="text-xs text-[var(--text-secondary)]">Features</p>
                <p className="mt-1 text-xl font-semibold">{features.length}</p>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <p className="text-xs text-[var(--text-secondary)]">Members</p>
                <p className="mt-1 text-xl font-semibold">{members.length}</p>
              </div>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
              <h2 className="mb-3 text-sm font-semibold">
                Status Breakdown
              </h2>
              <div className="space-y-2.5">
                {TICKET_STATUSES.map((st) => {
                  const count = tickets.filter((t) => t.status === st).length;
                  const pct =
                    tickets.length > 0
                      ? Math.round((count / tickets.length) * 100)
                      : 0;
                  return (
                    <div key={st} className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span>{TICKET_STATUS_LABEL[st]}</span>
                        <span className="font-mono text-[var(--text-secondary)]">
                          {count} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                        <div
                          className="h-full rounded-full bg-indigo-600"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="space-y-6 lg:col-span-4">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
              <h2 className="mb-3 text-sm font-semibold">Project Details</h2>
              <dl className="space-y-2.5 text-xs">
                <div className="flex justify-between">
                  <dt className="text-[var(--text-secondary)]">Key</dt>
                  <dd className="font-mono font-semibold">{project.projectKey}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--text-secondary)]">Status</dt>
                  <dd>
                    <ProjectStatusBadge status={project.status} />
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--text-secondary)]">Your Role</dt>
                  <dd>{myRole ? <ProjectRoleBadge role={myRole} /> : "—"}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--text-secondary)]">Ticket Counter</dt>
                  <dd className="font-mono">{project.ticketCounter}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--text-secondary)]">Created</dt>
                  <dd>{new Date(project.createdAt).toLocaleDateString()}</dd>
                </div>
              </dl>
            </div>

            <ProjectGitHubSection projectId={project.id} myRole={myRole} />
          </div>
        </div>
      )}

      {activeTab === "board" && user && (
        <KanbanBoard
          projectId={project.id}
          tickets={tickets}
          ticketLabelsMap={ticketLabelsMap}
          currentUser={user}
          myRole={myRole}
          onSelectTicket={(id) => setSelectedTicketId(id)}
          onStatusUpdated={loadWorkspace}
        />
      )}

      {activeTab === "backlog" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="text"
              value={backlogSearch}
              onChange={(e) => setBacklogSearch(e.target.value)}
              placeholder="Search key or title..."
              className="w-64 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs"
            />
            <select
              value={backlogStatus}
              onChange={(e) =>
                setBacklogStatus(e.target.value as TicketStatus | "ALL")
              }
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs"
            >
              <option value="ALL">All Statuses</option>
              {TICKET_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {TICKET_STATUS_LABEL[st]}
                </option>
              ))}
            </select>
            <select
              value={backlogPriority}
              onChange={(e) =>
                setBacklogPriority(e.target.value as TicketPriority | "ALL")
              }
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs"
            >
              <option value="ALL">All Priorities</option>
              {TICKET_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          {filteredBacklog.length === 0 ? (
            <EmptyState
              icon={List}
              title="No tickets found"
              description="Create a ticket or adjust your backlog filters."
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Key</th>
                    <th className="px-4 py-3 font-semibold">Title</th>
                    <th className="px-4 py-3 font-semibold">Type</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold">Priority</th>
                    <th className="px-4 py-3 font-semibold">Assignee</th>
                    <th className="px-4 py-3 font-semibold">Feature</th>
                    <th className="px-4 py-3 font-semibold">Due Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {filteredBacklog.map((t) => (
                    <tr
                      key={t.id}
                      onClick={() => setSelectedTicketId(t.id)}
                      className="cursor-pointer transition hover:bg-[var(--bg-subtle)]/50"
                    >
                      <td className="px-4 py-3 font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                        {t.key}
                      </td>
                      <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                        {t.title}
                      </td>
                      <td className="px-4 py-3">
                        <TicketTypeBadge type={t.type} />
                      </td>
                      <td className="px-4 py-3">
                        <TicketStatusBadge status={t.status} />
                      </td>
                      <td className="px-4 py-3">
                        <PriorityBadge priority={t.priority} />
                      </td>
                      <td className="px-4 py-3 text-[var(--text-secondary)]">
                        {t.assignee ? (
                          t.assignee.name || t.assignee.email
                        ) : (
                          <div className="flex items-center gap-2">
                            <span>Unassigned</span>
                            {canChangeTicketAssignee(myRole) &&
                              t.status !== "DONE" &&
                              t.status !== "CANCELLED" && (
                                <button
                                  type="button"
                                  disabled={Boolean(backlogAutoAssigningId)}
                                  onClick={(e) => handleBacklogAutoAssign(e, t)}
                                  className="inline-flex items-center gap-1 rounded border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-semibold text-indigo-600 hover:bg-indigo-500/20 disabled:opacity-50 dark:text-indigo-400"
                                >
                                  {backlogAutoAssigningId === t.id ? (
                                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                  ) : (
                                    <Sparkles className="h-2.5 w-2.5" />
                                  )}
                                  Auto-Assign
                                </button>
                              )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[var(--text-secondary)]">
                        {t.feature?.name ?? "—"}
                      </td>
                      <td className="px-4 py-3 text-[var(--text-muted)]">
                        {t.dueDate
                          ? new Date(t.dueDate).toLocaleDateString()
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === "features" && (
        <ProjectFeaturesTab
          projectId={project.id}
          myRole={myRole}
          features={features}
          tickets={tickets}
          onRefresh={loadWorkspace}
          onSelectTicket={(id) => setSelectedTicketId(id)}
        />
      )}

      {activeTab === "members" && (
        <ProjectMembersTab
          projectId={project.id}
          myRole={myRole}
          members={members}
          invitations={invitations}
          joinRequests={joinRequests}
          onRefresh={loadWorkspace}
        />
      )}

      {activeTab === "labels" && (
        <ProjectLabelsTab
          projectId={project.id}
          myRole={myRole}
          labels={labels}
          onRefresh={loadWorkspace}
        />
      )}

      {activeTab === "activity" && (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <h2 className="mb-4 text-sm font-semibold">
            Project Ticket Activity Log
          </h2>
          {activities.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="No activity recorded yet"
              description="Ticket claims and comment events will appear here chronologically."
            />
          ) : (
            <div className="space-y-3">
              {activities.map((act) => (
                <div
                  key={act.id}
                  className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-3 text-xs last:border-0"
                >
                  <div>
                    <p className="font-semibold text-[var(--text-primary)]">
                      {act.action.replaceAll("_", " ")}
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {act.user?.name || act.user?.email || "System"}
                    </p>
                  </div>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {new Date(act.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === "settings" && (
        <div className="max-w-2xl space-y-6">
          <ProjectGitHubSection
            projectId={project.id}
            myRole={myRole}
            editable
          />
          <form
            onSubmit={handleSaveSettings}
            className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
          >
            <h2 className="text-sm font-semibold">General Settings</h2>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                Project Name
              </label>
              <input
                type="text"
                required
                disabled={!canDeleteProject(myRole)}
                value={settingsName}
                onChange={(e) => setSettingsName(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm disabled:opacity-70"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                Description
              </label>
              <textarea
                rows={3}
                disabled={!canDeleteProject(myRole)}
                value={settingsDesc}
                onChange={(e) => setSettingsDesc(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm disabled:opacity-70"
              />
            </div>
            {canDeleteProject(myRole) ? (
              <button
                type="submit"
                disabled={savingSettings}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {savingSettings ? "Saving..." : "Save Changes"}
              </button>
            ) : (
              <p className="text-xs text-[var(--text-muted)]">
                Only the project Team Lead can modify project settings.
              </p>
            )}
          </form>

          {canDeleteProject(myRole) && (
            <div className="rounded-xl border border-red-200 bg-red-50/40 p-5 dark:border-red-900/60 dark:bg-red-950/20">
              <h3 className="text-sm font-semibold text-red-700 dark:text-red-400">
                Danger Zone
              </h3>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Deleting this project permanently removes all tickets, features,
                labels, comments, and memberships.
              </p>
              <button
                type="button"
                onClick={() => setDeleteDialogOpen(true)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Project
              </button>
            </div>
          )}
        </div>
      )}

      <CreateTicketModal
        open={createTicketOpen}
        onClose={() => setCreateTicketOpen(false)}
        projectId={project.id}
        githubSyncEnabled={Boolean(project.githubSyncEnabled)}
        members={members}
        membersLoading={false}
        membersError={null}
        features={features}
        featuresLoading={false}
        featuresError={null}
        labels={labels}
        onCreated={loadWorkspace}
      />

      {user && (
        <TicketDetailDrawer
          projectId={project.id}
          ticketId={selectedTicketId}
          currentUser={user}
          myRole={myRole}
          members={members}
          features={features}
          projectLabels={labels}
          onClose={() => setSelectedTicketId(null)}
          onUpdated={loadWorkspace}
        />
      )}

      <ConfirmDialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        onConfirm={handleDeleteProject}
        title={`Delete project "${project.name}"?`}
        description="This action cannot be undone. All tickets, comments, and memberships will be deleted."
        confirmLabel="Delete project"
        variant="danger"
        loading={deletingProject}
      />
    </div>
  );
}
