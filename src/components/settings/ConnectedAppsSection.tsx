"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Link2Off,
  Loader2,
  PlugZap,
  ShieldCheck,
} from "lucide-react";
import { useToast } from "@/components/providers/ToastProvider";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

type ConnectedApp = {
  clientId: string;
  clientName: string;
  clientUri: string | null;
  isCimd: boolean;
  scopes: string[];
  grantedAt: string;
  lastUsedAt: string | null;
  status: string;
};

export function ConnectedAppsSection() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [apps, setApps] = useState<ConnectedApp[]>([]);
  const [mcpEndpoint, setMcpEndpoint] = useState("");
  const [revokeTarget, setRevokeTarget] = useState<ConnectedApp | null>(null);
  const [revoking, setRevoking] = useState(false);

  const loadApps = useCallback(async () => {
    try {
      const res = await fetch("/api/oauth/clients", {
        credentials: "include",
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data) {
        setApps(data.apps ?? []);
        setMcpEndpoint(data.mcpEndpoint ?? "");
      }
    } catch {
      toast({
        title: "Failed to load connected applications",
        variant: "error",
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    let active = true;
    fetch("/api/oauth/clients", { credentials: "include" })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (active && res.ok && data) {
          setApps(data.apps ?? []);
          setMcpEndpoint(data.mcpEndpoint ?? "");
        }
      })
      .catch(() => {
        if (active) {
          toast({
            title: "Failed to load connected applications",
            variant: "error",
          });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [toast]);

  const handleRevoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      const res = await fetch("/api/oauth/clients", {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId: revokeTarget.clientId }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.message || "Failed to revoke access.");
      }
      toast({
        title: `Revoked access for ${revokeTarget.clientName}`,
        variant: "success",
      });
      setRevokeTarget(null);
      await loadApps();
    } catch (err) {
      toast({
        title:
          err instanceof Error ? err.message : "Failed to revoke access.",
        variant: "error",
      });
    } finally {
      setRevoking(false);
    }
  };

  const handleCopyEndpoint = async () => {
    if (!mcpEndpoint) return;
    try {
      await navigator.clipboard.writeText(mcpEndpoint);
      toast({ title: "Copied MCP server URL", variant: "success" });
    } catch {
      toast({ title: "Copy failed", variant: "error" });
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <PlugZap className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              Connected MCP Applications (Claude & External AI Clients)
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Manage external AI assistants authorized to access your projects and tickets using per-user OAuth 2.1 + PKCE grants. Revoking an app disconnects only your account.
            </p>
          </div>
        </div>

        {mcpEndpoint && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2 text-xs">
            <div className="min-w-0">
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                Remote MCP Streamable HTTP Endpoint:{" "}
              </span>
              <code className="break-all font-mono text-[11px] text-[var(--text-primary)]">
                {mcpEndpoint}
              </code>
            </div>
            <button
              type="button"
              onClick={handleCopyEndpoint}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
            >
              <Copy className="h-3 w-3" />
              Copy URL
            </button>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        {loading ? (
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading connected applications...
          </div>
        ) : apps.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--border-subtle)] p-6 text-center text-xs text-[var(--text-secondary)]">
            No external MCP applications are connected to your account yet. When you connect Claude.ai or another MCP client via OAuth, it will appear here.
          </div>
        ) : (
          <div className="space-y-3">
            {apps.map((app) => (
              <div
                key={app.clientId}
                className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[var(--text-primary)]">
                      {app.clientName}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-3 w-3" />
                      {app.status}
                    </span>
                    {app.isCimd && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/10 px-2 py-0.5 text-[10px] font-medium text-indigo-600 dark:text-indigo-400">
                        <ShieldCheck className="h-3 w-3" />
                        Verified CIMD
                      </span>
                    )}
                  </div>

                  {app.clientUri && (
                    <a
                      href={app.clientUri}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      {app.clientUri}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}

                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {app.scopes.map((s) => (
                      <span
                        key={s}
                        className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
                      >
                        {s}
                      </span>
                    ))}
                  </div>

                  <p className="text-[11px] text-[var(--text-muted)]">
                    Authorized {new Date(app.grantedAt).toLocaleString()}
                    {app.lastUsedAt
                      ? ` · Last used ${new Date(app.lastUsedAt).toLocaleString()}`
                      : " · Not used yet"}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setRevokeTarget(app)}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-500/20 dark:text-red-400"
                >
                  <Link2Off className="h-3.5 w-3.5" />
                  Revoke access
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title={`Revoke ${revokeTarget?.clientName ?? "application"} access?`}
        description="This immediately invalidates all active MCP access tokens and refresh tokens issued to this application for your account. Other workspace users are unaffected."
        confirmLabel="Revoke Access"
        variant="danger"
        loading={revoking}
        onClose={() => setRevokeTarget(null)}
        onConfirm={handleRevoke}
      />
    </div>
  );
}
