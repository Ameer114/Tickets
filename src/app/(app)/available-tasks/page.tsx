"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Hand, Layers, Sparkles } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { PriorityBadge, TicketStatusBadge, TicketTypeBadge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { CardGridSkeleton } from "@/components/ui/Skeleton";
import {
  memberApi,
  projectApi,
  ticketApi,
  type Project,
  type Ticket,
} from "@/lib/api";
import { ApiError } from "@/lib/api-client";
import { canClaimAvailableTickets } from "@/lib/permissions";

type AvailableItem = {
  project: Project;
  ticket: Ticket;
};

export default function AvailableTasksPage() {
  const { user } = useAuth();
  const { toast } = useToast();

  const [items, setItems] = useState<AvailableItem[]>([]);
  const [devProjectCount, setDevProjectCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [claimingId, setClaimingId] = useState<string | null>(null);

  const loadAvailable = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const projRes = await projectApi.list();
      let devCount = 0;

      const results = await Promise.all(
        projRes.projects.map(async (proj) => {
          const memRes = await memberApi.list(proj.id).catch(() => null);
          const myRole =
            memRes?.members.find((m) => m.userId === user.id)?.role ?? null;
          if (!canClaimAvailableTickets(myRole)) return [] as AvailableItem[];
          devCount += 1;
          const avail = await ticketApi.listAvailable(proj.id);
          return avail.tickets.map((ticket) => ({ project: proj, ticket }));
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

  const handleClaim = async (projectId: string, ticketId: string) => {
    setClaimingId(ticketId);
    try {
      const res = await ticketApi.claim(projectId, ticketId);
      toast({
        title: `Claimed ${res.ticket.key}`,
        description: "The ticket is now assigned to you.",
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
      await loadAvailable();
    } finally {
      setClaimingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          Available Tasks
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Unassigned open tickets from projects where you hold the{" "}
          <span className="font-mono font-medium">DEVELOPER</span> project role.
        </p>
      </div>

      {loading ? (
        <CardGridSkeleton count={6} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadAvailable} />
      ) : devProjectCount === 0 ? (
        <EmptyState
          icon={Sparkles}
          title="No Developer project memberships"
          description="Only project members with the DEVELOPER role can view and claim unassigned tickets."
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Sparkles}
          title="No unassigned tickets available"
          description="All active tickets across your Developer projects are currently assigned."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {items.map(({ project, ticket }) => (
            <div
              key={ticket.id}
              className="flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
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

                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Project: {project.projectKey} · {project.name}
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

                <p className="mt-3 text-[11px] text-[var(--text-muted)]">
                  Creator:{" "}
                  {ticket.createdBy?.name || ticket.createdBy?.email || "Member"}
                </p>
              </div>

              <button
                type="button"
                disabled={claimingId === ticket.id}
                onClick={() => handleClaim(project.id, ticket.id)}
                className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
              >
                <Hand className="h-3.5 w-3.5" />
                {claimingId === ticket.id ? "Claiming..." : "Claim Ticket"}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
