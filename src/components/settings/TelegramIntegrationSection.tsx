"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Link2Off,
  Loader2,
  RefreshCw,
  Send,
} from "lucide-react";
import { useToast } from "@/components/providers/ToastProvider";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import {
  telegramApi,
  type TelegramLinkSessionResponse,
  type TelegramStatusResponse,
} from "@/lib/api";
import { ApiError } from "@/lib/api-client";

export function TelegramIntegrationSection() {
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<TelegramStatusResponse | null>(null);
  const [creatingLink, setCreatingLink] = useState(false);
  const [linkSession, setLinkSession] =
    useState<TelegramLinkSessionResponse | null>(null);
  const [copiedCommand, setCopiedCommand] = useState(false);
  const [updatingPref, setUpdatingPref] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const loadStatus = useCallback(async () => {
    try {
      const res = await telegramApi.getStatus();
      setStatus(res);
      if (res.connected) {
        setLinkSession(null);
      }
    } catch {
      toast({
        variant: "error",
        title: "Failed to load Telegram status",
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await telegramApi.getStatus();
        if (cancelled) return;
        setStatus(res);
        if (res.connected) {
          setLinkSession(null);
        }
      } catch {
        if (!cancelled) {
          toast({
            variant: "error",
            title: "Failed to load Telegram status",
          });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [toast]);

  // Poll gently every 3s while user is completing /start in Telegram
  useEffect(() => {
    if (!linkSession || status?.connected) return;
    const timer = setInterval(() => {
      void loadStatus();
    }, 3000);
    return () => clearInterval(timer);
  }, [linkSession, status?.connected, loadStatus]);

  const handleConnect = async () => {
    setCreatingLink(true);
    try {
      const res = await telegramApi.createLinkSession();
      setLinkSession(res);
      toast({
        variant: "success",
        title: "Telegram link ready",
        description: "Open the link in Telegram and press Start to complete linking.",
      });
    } catch (err) {
      toast({
        variant: "error",
        title: "Could not start Telegram linking",
        description:
          err instanceof ApiError ? err.message : "Please try again.",
      });
    } finally {
      setCreatingLink(false);
    }
  };

  const handleCopyFallback = async () => {
    if (!linkSession) return;
    try {
      await navigator.clipboard.writeText(linkSession.commandFallback);
      setCopiedCommand(true);
      setTimeout(() => setCopiedCommand(false), 2000);
    } catch {
      toast({
        variant: "error",
        title: "Could not copy command",
      });
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadStatus();
    setRefreshing(false);
  };

  const handleToggleNotifications = async () => {
    if (!status?.connection) return;
    const nextValue = !status.connection.notificationsEnabled;
    setUpdatingPref(true);
    try {
      const res = await telegramApi.updatePreferences(nextValue);
      setStatus((prev) =>
        prev ? { ...prev, connection: res.connection } : prev
      );
      toast({
        variant: "success",
        title: nextValue
          ? "Telegram notifications enabled"
          : "Telegram notifications disabled",
      });
    } catch (err) {
      toast({
        variant: "error",
        title: "Failed to update preference",
        description:
          err instanceof ApiError ? err.message : "Please try again.",
      });
    } finally {
      setUpdatingPref(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      await telegramApi.disconnect();
      setDisconnectOpen(false);
      setLinkSession(null);
      await loadStatus();
      toast({
        variant: "success",
        title: "Telegram disconnected",
      });
    } catch (err) {
      toast({
        variant: "error",
        title: "Failed to disconnect Telegram",
        description:
          err instanceof ApiError ? err.message : "Please try again.",
      });
    } finally {
      setDisconnecting(false);
    }
  };

  const connection = status?.connection ?? null;
  const fullName = [connection?.firstName, connection?.lastName]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <Send className="h-4 w-4 text-sky-500" />
            Telegram Integration
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Link your Telegram account to check tasks, claim available tickets, and receive assignment notifications directly inside Telegram.
          </p>
        </div>

        {loading ? null : status?.connected ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Connected
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
            <AlertTriangle className="h-3.5 w-3.5" />
            Not connected
          </span>
        )}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-4 text-xs text-[var(--text-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading Telegram integration...
        </div>
      ) : status?.connected && connection ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-sky-500/15 text-sky-500">
                <Send className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-[var(--text-primary)]">
                    {fullName || (connection.telegramUsername ? `@${connection.telegramUsername}` : "Telegram User")}
                  </span>
                  {connection.telegramUsername && (
                    <span className="rounded-md bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-mono text-[var(--text-secondary)]">
                      @{connection.telegramUsername}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Telegram ID: {connection.telegramUserId} · Linked{" "}
                  {new Date(connection.linkedAt).toLocaleString()}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setDisconnectOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-500/20 dark:text-red-400"
            >
              <Link2Off className="h-3.5 w-3.5" />
              Disconnect Telegram
            </button>
          </div>

          {connection.lastError && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              <strong>Last notification delivery notice:</strong> {connection.lastError}
            </div>
          )}

          {/* Notification Preference Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] p-4">
            <div className="flex items-start gap-2.5">
              <Bell className="mt-0.5 h-4 w-4 text-[var(--text-muted)]" />
              <div>
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  Telegram Ticket Notifications
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                  Receive direct Telegram messages when a ticket is assigned to you or claimed by a developer.
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={connection.notificationsEnabled}
              disabled={updatingPref}
              onClick={handleToggleNotifications}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition disabled:opacity-60 ${
                connection.notificationsEnabled
                  ? "bg-emerald-600 text-white hover:bg-emerald-700"
                  : "border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
              }`}
            >
              {updatingPref && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {connection.notificationsEnabled ? "Enabled" : "Disabled"}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {!status?.configured ? (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-700 dark:text-amber-300 space-y-1.5">
              <p className="font-semibold">Telegram Bot is not configured on this server yet</p>
              <p>
                Configure <code>TELEGRAM_BOT_TOKEN</code>, <code>TELEGRAM_BOT_USERNAME</code>, and{" "}
                <code>TELEGRAM_WEBHOOK_SECRET</code> in your server environment before connecting accounts.
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4">
              <div>
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  Link @{status.botUsername}
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                  Generates a secure single-use linking token valid for 10 minutes.
                </p>
              </div>
              <button
                type="button"
                disabled={creatingLink}
                onClick={handleConnect}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {creatingLink ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                {linkSession ? "Generate New Link" : "Connect Telegram"}
              </button>
            </div>
          )}

          {linkSession && (
            <div className="rounded-lg border border-[var(--border-subtle)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    Complete Linking in Telegram
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                    Click <strong>Open in Telegram</strong> and tap <strong>Start</strong> inside the chat with @{linkSession.botUsername}. Expires at{" "}
                    {new Date(linkSession.expiresAt).toLocaleTimeString()}.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={linkSession.deepLink}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-sky-700"
                  >
                    Open in Telegram
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                  <button
                    type="button"
                    onClick={handleRefresh}
                    disabled={refreshing}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                  >
                    {refreshing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    Check Connection
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-[var(--bg-subtle)] px-3 py-2 text-[11px]">
                <span className="text-[var(--text-secondary)]">
                  Or send manually in Telegram:{" "}
                  <code className="font-mono text-[var(--text-primary)]">
                    {linkSession.commandFallback}
                  </code>
                </span>
                <button
                  type="button"
                  onClick={handleCopyFallback}
                  className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  {copiedCommand ? (
                    <>
                      <Check className="h-3 w-3" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      Copy
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={disconnectOpen}
        onClose={() => setDisconnectOpen(false)}
        onConfirm={handleDisconnect}
        title="Disconnect Telegram account?"
        description="You will no longer receive Telegram ticket notifications or use Telegram bot commands until you link your account again."
        confirmLabel="Disconnect"
        loading={disconnecting}
        variant="danger"
      />
    </div>
  );
}
