"use client";

import React, { useCallback, useEffect, useState } from "react";
import { UserPlus } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { RequestStatusBadge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { TableSkeleton } from "@/components/ui/Skeleton";
import {
  joinRequestApi,
  memberApi,
  projectApi,
  type Project,
  type ProjectJoinRequest,
} from "@/lib/api";
import { ApiError } from "@/lib/api-client";
import { canManageInvitationsAndJoinRequests } from "@/lib/permissions";

export default function JoinRequestsPage() {
  const { user } = useAuth();
  const { toast } = useToast();

  // Request to join a project
  const [targetProjectId, setTargetProjectId] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Team Lead review queue
  const [leadProjects, setLeadProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [requests, setRequests] = useState<ProjectJoinRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadQueueForProject = useCallback(async (projectId: string) => {
    if (!projectId) {
      setRequests([]);
      return;
    }
    const res = await joinRequestApi.listForProject(projectId);
    setRequests(res.joinRequests);
  }, []);

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const projRes = await projectApi.list();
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
        const firstId = selectedProjectId || leadList[0].id;
        setSelectedProjectId(firstId);
        await loadQueueForProject(firstId);
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load join requests."
      );
    } finally {
      setLoading(false);
    }
  }, [user, selectedProjectId, loadQueueForProject]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadAll();
    });
    return () => {
      active = false;
    };
  }, [loadAll]);

  const handleRequestJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await joinRequestApi.create(
        targetProjectId.trim(),
        message.trim() || undefined
      );
      toast({
        title: "Join request submitted",
        description: "The Team Lead has been notified.",
        variant: "success",
      });
      setTargetProjectId("");
      setMessage("");
    } catch (err) {
      toast({
        title: "Failed to submit join request",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReview = async (
    requestId: string,
    decision: "APPROVED" | "REJECTED"
  ) => {
    if (!selectedProjectId) return;
    try {
      await joinRequestApi.review(selectedProjectId, requestId, decision);
      toast({
        title: `Join request ${decision.toLowerCase()}`,
        variant: "success",
      });
      await loadQueueForProject(selectedProjectId);
    } catch (err) {
      toast({
        title: "Review failed",
        description: err instanceof ApiError ? err.message : undefined,
        variant: "error",
      });
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          Join Requests
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Request access to an existing project or review incoming requests as a
          Team Lead.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Submit Join Request */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Request Project Access
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Enter a Project ID shared by a Team Lead to request membership.
          </p>

          <form onSubmit={handleRequestJoin} className="mt-4 space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Project ID *
              </label>
              <input
                type="text"
                required
                value={targetProjectId}
                onChange={(e) => setTargetProjectId(e.target.value)}
                placeholder="Project UUID..."
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Message (optional)
              </label>
              <textarea
                rows={3}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Introduce yourself or explain your role..."
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? "Submitting..." : "Submit Join Request"}
            </button>
          </form>
        </section>

        {/* Review Incoming Requests */}
        <section className="space-y-3 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Incoming Requests (Team Lead)
            </h2>
            {leadProjects.length > 0 && (
              <select
                value={selectedProjectId}
                onChange={(e) => {
                  setSelectedProjectId(e.target.value);
                  loadQueueForProject(e.target.value);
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

          {loading ? (
            <TableSkeleton rows={4} />
          ) : error ? (
            <ErrorState message={error} onRetry={loadAll} />
          ) : leadProjects.length === 0 ? (
            <EmptyState
              icon={UserPlus}
              title="No Team Lead projects"
              description="Only Team Leads can view and approve/reject incoming project join requests."
            />
          ) : requests.length === 0 ? (
            <EmptyState
              icon={UserPlus}
              title="No join requests for this project"
              description="Requests submitted by other users will appear here for review."
            />
          ) : (
            <div className="space-y-3">
              {requests.map((req) => (
                <div
                  key={req.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {req.user.name || req.user.email}
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        {req.user.email} · Requested{" "}
                        {new Date(req.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <RequestStatusBadge status={req.status} />
                  </div>

                  {req.message && (
                    <p className="mt-2 rounded-lg bg-[var(--bg-subtle)] px-3 py-2 text-[var(--text-secondary)]">
                      {req.message}
                    </p>
                  )}

                  {req.status === "PENDING" && (
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleReview(req.id, "APPROVED")}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
                      >
                        Approve (as DEVELOPER)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReview(req.id, "REJECTED")}
                        className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 font-medium text-red-600 hover:bg-red-50 dark:text-red-400"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
