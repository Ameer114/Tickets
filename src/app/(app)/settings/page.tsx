"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ExternalLink,
  FolderGit2,
  GitBranch,
  KeyRound,
  Link2Off,
  Loader2,
  Moon,
  PlugZap,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sliders,
  Sun,
  User as UserIcon,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useTheme } from "@/components/providers/ThemeProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { GlobalRoleBadge } from "@/components/ui/Badge";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ConnectedAppsSection } from "@/components/settings/ConnectedAppsSection";
import { TelegramIntegrationSection } from "@/components/settings/TelegramIntegrationSection";
import {
  githubApi,
  pushApi,
  type PlatformGitHubConfig,
  type UserGitHubConnection,
} from "@/lib/api";
import { ApiError } from "@/lib/api-client";

type SettingsTab =
  | "general"
  | "account"
  | "profile"
  | "notifications"
  | "integrations"
  | "connected-apps"
  | "github";

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function SettingsContent() {
  const { user } = useAuth();
  const { theme, setTheme } = useTheme();
  const { toast } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();

  const isPlatformAdmin = user?.globalRole === "PLATFORM_ADMIN";

  const requestedTab = searchParams.get("tab") as SettingsTab | null;
  const validTabs: SettingsTab[] = isPlatformAdmin
    ? ["general", "account", "profile", "notifications", "integrations", "connected-apps", "github"]
    : ["general", "account", "profile", "notifications", "integrations", "connected-apps"];

  const activeTab: SettingsTab =
    requestedTab && validTabs.includes(requestedTab) ? requestedTab : "general";

  const setActiveTab = (tab: SettingsTab) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", tab);
    router.replace(`/settings?${params.toString()}`);
  };

  // Developer GitHub connection state
  const [devLoading, setDevLoading] = useState(true);
  const [devConnected, setDevConnected] = useState(false);
  const [oauthConfigured, setOauthConfigured] = useState(false);
  const [devConnection, setDevConnection] =
    useState<UserGitHubConnection | null>(null);
  const [disconnectDevOpen, setDisconnectDevOpen] = useState(false);
  const [disconnectingDev, setDisconnectingDev] = useState(false);
  const [personalToken, setPersonalToken] = useState("");
  const [savingPersonalToken, setSavingPersonalToken] = useState(false);

  // Admin GitHub App state
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminConfig, setAdminConfig] = useState<PlatformGitHubConfig | null>(
    null
  );
  const [appId, setAppId] = useState("");
  const [installationId, setInstallationId] = useState("");
  const [organization, setOrganization] = useState("");
  const [privateKeyPem, setPrivateKeyPem] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [defaultVisibility, setDefaultVisibility] = useState<
    "private" | "public"
  >("private");
  const [allowVisibilityChoice, setAllowVisibilityChoice] = useState(false);
  const [defaultBaseBranch, setDefaultBaseBranch] = useState("main");
  const [oauthClientId, setOauthClientId] = useState("");
  const [oauthClientSecret, setOauthClientSecret] = useState("");
  const [vapidPublicKeyInput, setVapidPublicKeyInput] = useState("");
  const [vapidPrivateKeyInput, setVapidPrivateKeyInput] = useState("");
  const [vapidSubject, setVapidSubject] = useState("mailto:admin@localhost");
  const [savingAdmin, setSavingAdmin] = useState(false);
  const [savingOAuth, setSavingOAuth] = useState(false);
  const [savingVapid, setSavingVapid] = useState(false);
  const [generatingVapid, setGeneratingVapid] = useState(false);
  const [verifyingAdmin, setVerifyingAdmin] = useState(false);
  const [disconnectAdminOpen, setDisconnectAdminOpen] = useState(false);
  const [disconnectingAdmin, setDisconnectingAdmin] = useState(false);

  // Web Push notification state
  const [pushLoading, setPushLoading] = useState(true);
  const [vapidConfigured, setVapidConfigured] = useState(false);
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);

  const loadDeveloperGitHub = useCallback(async () => {
    try {
      const res = await githubApi.getMyConnection();
      setDevConnected(res.connected);
      setOauthConfigured(res.oauthConfigured);
      setDevConnection(res.connection);
    } catch {
      // ignore initial error
    } finally {
      setDevLoading(false);
    }
  }, []);

  const loadAdminGitHub = useCallback(async () => {
    if (!isPlatformAdmin) return;
    setAdminLoading(true);
    try {
      const res = await githubApi.adminGetConfig();
      const cfg = res.config;
      setAdminConfig(cfg);
      setAppId(cfg.appId || "");
      setInstallationId(cfg.installationId || "");
      setOrganization(cfg.organization || "");
      setDefaultVisibility(cfg.defaultVisibility);
      setAllowVisibilityChoice(cfg.allowVisibilityChoice);
      setDefaultBaseBranch(cfg.defaultBaseBranch || "main");
      setOauthClientId(cfg.oauthClientId || "");
      setVapidPublicKeyInput(cfg.vapidPublicKey || "");
      setVapidSubject(cfg.vapidSubject || "mailto:admin@localhost");
    } catch {
      // handled silently
    } finally {
      setAdminLoading(false);
    }
  }, [isPlatformAdmin]);

  const loadPushState = useCallback(async () => {
    try {
      const status = await pushApi.getStatus();
      setVapidConfigured(status.configured);
      setVapidPublicKey(status.publicKey);
      if (
        typeof window !== "undefined" &&
        "serviceWorker" in navigator &&
        "PushManager" in window
      ) {
        const reg = await navigator.serviceWorker.getRegistration();
        const existing = await reg?.pushManager.getSubscription();
        setPushSubscribed(Boolean(existing));
      }
    } catch {
      // ignore
    } finally {
      setPushLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    void Promise.resolve().then(() => {
      void loadDeveloperGitHub();
      void loadPushState();
      if (isPlatformAdmin) {
        void loadAdminGitHub();
      }
    });
  }, [
    user,
    isPlatformAdmin,
    loadDeveloperGitHub,
    loadPushState,
    loadAdminGitHub,
  ]);

  useEffect(() => {
    const ghConnected = searchParams.get("githubConnected");
    const ghUser = searchParams.get("githubUser");
    const ghError = searchParams.get("githubError");
    if (ghConnected === "1") {
      toast({
        title: "GitHub account linked",
        description: ghUser
          ? `Verified as @${ghUser}`
          : "Your GitHub account is now connected.",
        variant: "success",
      });
      const params = new URLSearchParams(searchParams.toString());
      params.delete("githubConnected");
      params.delete("githubUser");
      router.replace(`/settings?${params.toString()}`);
    } else if (ghError) {
      toast({
        title: "GitHub connection failed",
        description:
          ghError === "oauth_not_configured"
            ? "GitHub OAuth is not configured yet. You can connect directly below using a verified GitHub token."
            : ghError,
        variant: "error",
      });
      const params = new URLSearchParams(searchParams.toString());
      params.delete("githubError");
      router.replace(`/settings?${params.toString()}`);
    }
  }, [searchParams, router, toast]);

  if (!user) return null;

  const handleDisconnectDeveloperGitHub = async () => {
    setDisconnectingDev(true);
    try {
      await githubApi.disconnectMe();
      toast({
        title: "GitHub disconnected",
        description: "Your personal GitHub link has been removed.",
        variant: "info",
      });
      setDisconnectDevOpen(false);
      await loadDeveloperGitHub();
    } catch (err) {
      toast({
        title: "Failed to disconnect",
        description: err instanceof ApiError ? err.message : "Try again.",
        variant: "error",
      });
    } finally {
      setDisconnectingDev(false);
    }
  };

  const handleConnectPersonalToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPersonalToken(true);
    try {
      const res = await githubApi.connectPersonalToken(personalToken);
      setPersonalToken("");
      toast({
        title: "GitHub account connected",
        description: res.message,
        variant: "success",
      });
      await loadDeveloperGitHub();
    } catch (err) {
      toast({
        title: "GitHub token verification failed",
        description:
          err instanceof ApiError
            ? err.message
            : "Ensure your token is valid and grants 'repo' access.",
        variant: "error",
      });
    } finally {
      setSavingPersonalToken(false);
    }
  };

  const handleSaveAdminConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAdmin(true);
    try {
      const res = await githubApi.adminSaveConfig({
        appId,
        installationId,
        organization,
        privateKeyPem: privateKeyPem.trim() || undefined,
        webhookSecret: webhookSecret.trim() || undefined,
        defaultVisibility,
        allowVisibilityChoice,
        defaultBaseBranch,
      });
      setAdminConfig(res.config);
      setPrivateKeyPem("");
      setWebhookSecret("");
      toast({
        title: "GitHub App configuration saved",
        description: "Secrets encrypted cleanly on the server. Click Verify Connection to test.",
        variant: "success",
      });
    } catch (err) {
      toast({
        title: "Save failed",
        description:
          err instanceof ApiError
            ? err.message
            : "Could not save GitHub App settings.",
        variant: "error",
      });
    } finally {
      setSavingAdmin(false);
    }
  };

  const handleVerifyAdminConfig = async () => {
    setVerifyingAdmin(true);
    try {
      const res = await githubApi.adminVerify();
      setAdminConfig(res.config);
      toast({
        title: "GitHub App verified",
        description: res.verification
          ? `Connected to ${res.verification.installationAccountLogin} (${res.verification.installationAccountType})`
          : "Connection healthy.",
        variant: "success",
      });
    } catch (err) {
      await loadAdminGitHub();
      toast({
        title: "Verification failed",
        description:
          err instanceof ApiError
            ? err.message
            : "Check App ID, Installation ID, Organization, and Private Key.",
        variant: "error",
      });
    } finally {
      setVerifyingAdmin(false);
    }
  };

  const handleSaveOAuthConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingOAuth(true);
    try {
      const res = await githubApi.adminSaveConfig({
        oauthClientId,
        oauthClientSecret: oauthClientSecret.trim() || undefined,
      });
      setAdminConfig(res.config);
      setOauthConfigured(res.config.oauthClientConfigured);
      setOauthClientSecret("");
      toast({
        title: "GitHub OAuth settings saved",
        description: "OAuth Client Secret encrypted and stored in Neon Postgres.",
        variant: "success",
      });
    } catch (err) {
      toast({
        title: "Failed to save OAuth settings",
        description: err instanceof ApiError ? err.message : "Try again.",
        variant: "error",
      });
    } finally {
      setSavingOAuth(false);
    }
  };

  const handleSaveVapidConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingVapid(true);
    try {
      const res = await githubApi.adminSaveConfig({
        vapidPublicKey: vapidPublicKeyInput,
        vapidPrivateKey: vapidPrivateKeyInput.trim() || undefined,
        vapidSubject,
      });
      setAdminConfig(res.config);
      setVapidConfigured(res.config.pushConfigured);
      setVapidPublicKey(res.config.vapidPublicKey);
      setVapidPrivateKeyInput("");
      toast({
        title: "Web Push VAPID settings saved",
        description: "VAPID Private Key encrypted and stored in Neon Postgres.",
        variant: "success",
      });
    } catch (err) {
      toast({
        title: "Failed to save VAPID settings",
        description: err instanceof ApiError ? err.message : "Try again.",
        variant: "error",
      });
    } finally {
      setSavingVapid(false);
    }
  };

  const handleGenerateVapidKeys = async () => {
    setGeneratingVapid(true);
    try {
      const res = await githubApi.adminGenerateVapidKeys(vapidSubject);
      setAdminConfig(res.config);
      setVapidPublicKeyInput(res.config.vapidPublicKey || "");
      setVapidPublicKey(res.config.vapidPublicKey);
      setVapidConfigured(res.config.pushConfigured);
      setVapidPrivateKeyInput("");
      toast({
        title: "VAPID keys generated",
        description: "EC P-256 keys created and encrypted in the database.",
        variant: "success",
      });
    } catch (err) {
      toast({
        title: "Failed to generate VAPID keys",
        description: err instanceof ApiError ? err.message : "Try again.",
        variant: "error",
      });
    } finally {
      setGeneratingVapid(false);
    }
  };

  const handleDisconnectAdminConfig = async () => {
    setDisconnectingAdmin(true);
    try {
      const res = await githubApi.adminDisconnect();
      setAdminConfig(res.config);
      setDisconnectAdminOpen(false);
      toast({
        title: "Platform GitHub disconnected",
        description: "Stored GitHub App credentials have been cleared.",
        variant: "info",
      });
    } catch (err) {
      toast({
        title: "Disconnect failed",
        description: err instanceof ApiError ? err.message : "Try again.",
        variant: "error",
      });
    } finally {
      setDisconnectingAdmin(false);
    }
  };

  const handleTogglePush = async () => {
    if (
      typeof window === "undefined" ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window)
    ) {
      toast({
        title: "Not supported",
        description: "Your browser does not support Web Push notifications.",
        variant: "error",
      });
      return;
    }

    setPushBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      if (pushSubscribed) {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await pushApi.unsubscribe(sub.endpoint);
          await sub.unsubscribe();
        }
        setPushSubscribed(false);
        toast({
          title: "Push notifications disabled",
          variant: "info",
        });
      } else {
        if (!vapidConfigured || !vapidPublicKey) {
          toast({
            title: "Web Push unconfigured",
            description:
              "VAPID keys (NEXT_PUBLIC_VAPID_PUBLIC_KEY & VAPID_PRIVATE_KEY) must be configured on the server.",
            variant: "error",
          });
          return;
        }
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          toast({
            title: "Permission blocked",
            description: "Please allow browser notifications to subscribe.",
            variant: "error",
          });
          return;
        }
        const sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        });
        await pushApi.subscribe(sub.toJSON());
        setPushSubscribed(true);
        toast({
          title: "Push notifications enabled",
          description: "You will receive updates for claimed tickets, PRs, and reviews.",
          variant: "success",
        });
      }
    } catch (err) {
      toast({
        title: "Push setup failed",
        description:
          err instanceof Error ? err.message : "Could not update push subscription.",
        variant: "error",
      });
    } finally {
      setPushBusy(false);
    }
  };

  const navItems: Array<{
    id: SettingsTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: "general", label: "General", icon: Settings2 },
    { id: "account", label: "Account", icon: Sliders },
    { id: "profile", label: "Profile", icon: UserIcon },
    { id: "notifications", label: "Notifications", icon: Bell },
    { id: "integrations", label: "Integrations", icon: FolderGit2 },
    { id: "connected-apps", label: "Connected Apps", icon: PlugZap },
    ...(isPlatformAdmin
      ? [{ id: "github" as const, label: "GitHub (Admin)", icon: ShieldCheck }]
      : []),
  ];

  const webhookEndpoint =
    typeof window !== "undefined"
      ? `${window.location.origin}/api/webhooks/github`
      : "/api/webhooks/github";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          Settings
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Manage your preferences, notifications, and GitHub development workflow integrations.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-4">
        {/* Settings Sidebar Nav */}
        <nav className="flex flex-row gap-1 overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 md:flex-col md:overflow-visible">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition ${
                  active
                    ? "bg-indigo-600 text-white shadow-xs"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Main Content */}
        <div className="space-y-6 md:col-span-3">
          {/* GENERAL */}
          {activeTab === "general" && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Appearance
              </h2>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Choose between Light and Dark mode across all workspaces.
              </p>

              <div className="mt-4 grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setTheme("light")}
                  className={`flex items-center justify-center gap-2 rounded-lg border p-3 text-xs font-medium transition ${
                    theme === "light"
                      ? "border-indigo-600 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                      : "border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  <Sun className="h-4 w-4" />
                  Light Mode
                </button>
                <button
                  type="button"
                  onClick={() => setTheme("dark")}
                  className={`flex items-center justify-center gap-2 rounded-lg border p-3 text-xs font-medium transition ${
                    theme === "dark"
                      ? "border-indigo-600 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                      : "border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  <Moon className="h-4 w-4" />
                  Dark Mode
                </button>
              </div>
            </div>
          )}

          {/* ACCOUNT */}
          {activeTab === "account" && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Account Overview
              </h2>
              <dl className="mt-4 space-y-3 text-xs">
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
                  <dt className="text-[var(--text-secondary)]">Email</dt>
                  <dd className="font-medium text-[var(--text-primary)]">
                    {user.email || "—"}
                  </dd>
                </div>
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
                  <dt className="text-[var(--text-secondary)]">Global Role</dt>
                  <dd>
                    <GlobalRoleBadge role={user.globalRole} />
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-[var(--text-secondary)]">User ID</dt>
                  <dd className="font-mono text-[11px] text-[var(--text-muted)]">
                    {user.id}
                  </dd>
                </div>
              </dl>
              <p className="mt-4 rounded-lg border border-dashed border-[var(--border-subtle)] px-3 py-2 text-[11px] text-[var(--text-muted)]">
                Authentication uses HTTP-only cookies. Password and email updates require backend support.
              </p>
            </div>
          )}

          {/* PROFILE */}
          {activeTab === "profile" && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-indigo-600 text-base font-semibold text-white">
                  {(user.name || user.email || "U").slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    {user.name || "Unnamed User"}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {user.email}
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[var(--text-primary)]">
                    Verified GitHub Identity
                  </span>
                  {devConnected && devConnection ? (
                    <span className="inline-flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" />@
                      {devConnection.accountLogin}
                    </span>
                  ) : (
                    <span className="text-[var(--text-muted)]">
                      Not linked
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                  Your linked GitHub account is required to receive write permissions on claimed ticket branches.
                </p>
              </div>
            </div>
          )}

          {/* NOTIFICATIONS */}
          {activeTab === "notifications" && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Notifications & Web Push
                </h2>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  In-app notifications are active for assignments, branch provisioning, Pull Requests, and reviews. Enable browser push notifications when installed as a PWA or on mobile.
                </p>
              </div>

              {pushLoading ? (
                <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Checking Web Push availability...
                </div>
              ) : (
                <div className="rounded-lg border border-[var(--border-subtle)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-[var(--text-primary)]">
                        Browser / Mobile Push Notifications
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                        {vapidConfigured
                          ? pushSubscribed
                            ? "Push alerts are active on this device."
                            : "VAPID push keys configured. Click to enable push alerts on this device."
                          : "Web Push VAPID keys are not configured yet. A Platform Admin can configure or auto-generate them in Settings → GitHub (Admin). In-app notifications remain active."}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={pushBusy || (!vapidConfigured && !pushSubscribed)}
                      onClick={handleTogglePush}
                      className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
                        pushSubscribed
                          ? "border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                          : "bg-indigo-600 text-white hover:bg-indigo-700"
                      }`}
                    >
                      {pushBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      {pushSubscribed ? "Disable Push" : "Enable Push"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* DEVELOPER INTEGRATIONS */}
          {activeTab === "integrations" && (
            <div className="space-y-5">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                    <FolderGit2 className="h-4 w-4" />
                    Personal GitHub Account
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Connect your own GitHub account so projects you create automatically create repositories in your GitHub account, and tickets you claim grant you push access. No Platform Admin setup is required.
                  </p>
                </div>
                {devConnected ? (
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

              {devLoading ? (
                <div className="flex items-center gap-2 py-4 text-xs text-[var(--text-muted)]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading GitHub connection...
                </div>
              ) : (
                <>
                  {devConnection && devConnection.status === "CONNECTED" ? (
                    <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4">
                      <div className="flex items-center gap-3">
                        {devConnection.avatarUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={devConnection.avatarUrl}
                            alt={devConnection.accountLogin}
                            className="h-10 w-10 rounded-full border border-[var(--border-subtle)]"
                          />
                        ) : (
                          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-surface)]">
                            <FolderGit2 className="h-5 w-5" />
                          </div>
                        )}
                        <div>
                          <div className="flex items-center gap-2">
                            <a
                              href={`https://github.com/${devConnection.accountLogin}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--text-primary)] hover:text-indigo-600"
                            >
                              @{devConnection.accountLogin}
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </div>
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            GitHub User ID: {devConnection.externalAccountId}
                            {devConnection.lastVerifiedAt
                              ? ` · Verified ${new Date(devConnection.lastVerifiedAt).toLocaleString()}`
                              : ""}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {oauthConfigured && (
                          <a
                            href="/api/integrations/github/oauth/start"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            Reconnect OAuth
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => setDisconnectDevOpen(true)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-500/20 dark:text-red-400"
                        >
                          <Link2Off className="h-3.5 w-3.5" />
                          Disconnect
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {oauthConfigured && (
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4">
                          <div>
                            <p className="text-xs font-semibold text-[var(--text-primary)]">
                              1-Click GitHub OAuth
                            </p>
                            <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                              Authorize Tickets to create repos & manage ticket branches under your GitHub account.
                            </p>
                          </div>
                          <a
                            href="/api/integrations/github/oauth/start"
                            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700"
                          >
                            <FolderGit2 className="h-4 w-4" />
                            Connect with GitHub OAuth
                          </a>
                        </div>
                      )}

                      <form
                        onSubmit={handleConnectPersonalToken}
                        className="space-y-3 rounded-lg border border-[var(--border-subtle)] p-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-semibold text-[var(--text-primary)]">
                              Connect directly with your GitHub Token
                            </p>
                            <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                              Verified live against GitHub&apos;s API and encrypted AES-256-GCM in the database (never returned to the browser).
                            </p>
                          </div>
                          <a
                            href="https://github.com/settings/tokens/new?scopes=repo,read:user&description=TrackFlow%20Project%20Platform"
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                          >
                            Generate Token on GitHub
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>

                        <div className="flex flex-col gap-2 sm:flex-row">
                          <input
                            type="password"
                            required
                            value={personalToken}
                            onChange={(e) => setPersonalToken(e.target.value)}
                            placeholder="ghp_... or github_pat_... (with repo scope)"
                            className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] focus:border-indigo-500 focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={savingPersonalToken}
                            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                          >
                            {savingPersonalToken && (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            )}
                            Verify & Connect
                          </button>
                        </div>
                      </form>
                    </div>
                  )}
                </>
              )}
            </div>

            <TelegramIntegrationSection />
            </div>
          )}

          {/* CONNECTED MCP APPLICATIONS */}
          {activeTab === "connected-apps" && <ConnectedAppsSection />}

          {/* PLATFORM ADMIN GITHUB APP SETTINGS */}
          {activeTab === "github" && isPlatformAdmin && (
            <div className="space-y-5">
              {/* Status Banner */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                      <ShieldCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                      Platform GitHub App Configuration
                    </h2>
                    <p className="mt-1 text-xs text-[var(--text-secondary)]">
                      Configure the organization-wide GitHub App used to automatically create project repositories, ticket branches, and branch push rulesets. Private keys and webhook secrets are encrypted at rest and never returned to the browser.
                    </p>
                  </div>
                  {adminConfig?.status === "CONNECTED" ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Connected {adminConfig.organization ? `(${adminConfig.organization})` : ""}
                    </span>
                  ) : adminConfig?.status === "ERROR" ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/10 px-2.5 py-1 text-xs font-medium text-red-600 dark:text-red-400">
                      <XCircle className="h-3.5 w-3.5" />
                      Connection Error
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-500/10 px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)]">
                      Not Connected
                    </span>
                  )}
                </div>

                {adminConfig?.lastError && (
                  <div className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                    <strong>Last error:</strong> {adminConfig.lastError}
                  </div>
                )}

                {adminConfig?.lastVerifiedAt && (
                  <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                    Last successful verification:{" "}
                    {new Date(adminConfig.lastVerifiedAt).toLocaleString()}
                    {adminConfig.appSlug ? ` · App slug: ${adminConfig.appSlug}` : ""}
                  </p>
                )}
              </div>

              {/* Config Form */}
              <form
                onSubmit={handleSaveAdminConfig}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    GitHub App Credentials & Defaults
                  </h3>
                  {adminLoading && (
                    <Loader2 className="h-4 w-4 animate-spin text-[var(--text-muted)]" />
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="gh-app-id"
                      className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                    >
                      GitHub App ID *
                    </label>
                    <input
                      id="gh-app-id"
                      type="text"
                      required
                      value={appId}
                      onChange={(e) => setAppId(e.target.value)}
                      placeholder="e.g. 987654"
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="gh-inst-id"
                      className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                    >
                      Installation ID *
                    </label>
                    <input
                      id="gh-inst-id"
                      type="text"
                      required
                      value={installationId}
                      onChange={(e) => setInstallationId(e.target.value)}
                      placeholder="e.g. 54321098"
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="gh-org"
                      className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                    >
                      GitHub Organization *
                    </label>
                    <input
                      id="gh-org"
                      type="text"
                      required
                      value={organization}
                      onChange={(e) => setOrganization(e.target.value)}
                      placeholder="e.g. acme-engineering"
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label
                      htmlFor="gh-pem"
                      className="text-xs font-medium text-[var(--text-secondary)]"
                    >
                      GitHub App Private Key (PEM){" "}
                      {adminConfig?.hasPrivateKey ? "" : "*"}
                    </label>
                    {adminConfig?.hasPrivateKey && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                        <KeyRound className="h-3 w-3" />
                        Encrypted key stored (leave blank to keep existing)
                      </span>
                    )}
                  </div>
                  <textarea
                    id="gh-pem"
                    rows={4}
                    required={!adminConfig?.hasPrivateKey}
                    value={privateKeyPem}
                    onChange={(e) => setPrivateKeyPem(e.target.value)}
                    placeholder={
                      adminConfig?.hasPrivateKey
                        ? "•••••••••••••••• (Paste new PEM private key only to rotate)"
                        : "-----BEGIN RSA PRIVATE KEY-----\n...\n-----END RSA PRIVATE KEY-----"
                    }
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-[11px] text-[var(--text-primary)] focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label
                        htmlFor="gh-webhook-secret"
                        className="text-xs font-medium text-[var(--text-secondary)]"
                      >
                        Webhook Secret
                      </label>
                      {adminConfig?.hasWebhookSecret && (
                        <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
                          Stored
                        </span>
                      )}
                    </div>
                    <input
                      id="gh-webhook-secret"
                      type="password"
                      value={webhookSecret}
                      onChange={(e) => setWebhookSecret(e.target.value)}
                      placeholder={
                        adminConfig?.hasWebhookSecret
                          ? "Leave blank to keep existing"
                          : "GitHub App webhook secret"
                      }
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="gh-vis"
                      className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                    >
                      Default Repo Visibility
                    </label>
                    <select
                      id="gh-vis"
                      value={defaultVisibility}
                      onChange={(e) =>
                        setDefaultVisibility(
                          e.target.value === "public" ? "public" : "private"
                        )
                      }
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-indigo-500 focus:outline-none"
                    >
                      <option value="private">Private (Recommended)</option>
                      <option value="public">Public</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="gh-base-branch"
                      className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                    >
                      Default Base Branch
                    </label>
                    <div className="relative">
                      <GitBranch className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
                      <input
                        id="gh-base-branch"
                        type="text"
                        value={defaultBaseBranch}
                        onChange={(e) => setDefaultBaseBranch(e.target.value)}
                        placeholder="main"
                        className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2 pr-3 pl-8 text-xs text-[var(--text-primary)] focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={allowVisibilityChoice}
                    onChange={(e) => setAllowVisibilityChoice(e.target.checked)}
                    className="h-4 w-4 rounded border-[var(--border-subtle)] accent-indigo-600"
                  />
                  Allow Team Leads to choose Public/Private visibility during project creation
                </label>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="submit"
                      disabled={savingAdmin}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
                    >
                      {savingAdmin && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      Save Configuration
                    </button>
                    <button
                      type="button"
                      disabled={verifyingAdmin || !adminConfig?.configured}
                      onClick={handleVerifyAdminConfig}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)] disabled:opacity-50"
                    >
                      {verifyingAdmin ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      Verify Connection
                    </button>
                  </div>

                  {adminConfig?.configured && (
                    <button
                      type="button"
                      onClick={() => setDisconnectAdminOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-500/20 dark:text-red-400"
                    >
                      <Link2Off className="h-3.5 w-3.5" />
                      Disconnect
                    </button>
                  )}
                </div>
              </form>

              {/* Developer GitHub OAuth Configuration (DB-stored & Encrypted) */}
              <form
                onSubmit={handleSaveOAuthConfig}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      Developer GitHub OAuth Credentials
                    </h3>
                    <p className="mt-1 text-xs text-[var(--text-secondary)]">
                      Stored encrypted in Neon PostgreSQL so developers can link their GitHub accounts via <strong>Settings → Integrations</strong> without editing <code>.env</code>. Callback URL:{" "}
                      <code className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px]">
                        {typeof window !== "undefined"
                          ? `${window.location.origin}/api/integrations/github/oauth/callback`
                          : "/api/integrations/github/oauth/callback"}
                      </code>
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                      adminConfig?.oauthClientConfigured
                        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                        : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                    }`}
                  >
                    {adminConfig?.oauthClientConfigured ? "Configured" : "Not Configured"}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="gh-oauth-id"
                      className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                    >
                      OAuth Client ID
                    </label>
                    <input
                      id="gh-oauth-id"
                      type="text"
                      value={oauthClientId}
                      onChange={(e) => setOauthClientId(e.target.value)}
                      placeholder="Ov23li..."
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label
                        htmlFor="gh-oauth-secret"
                        className="text-xs font-medium text-[var(--text-secondary)]"
                      >
                        OAuth Client Secret
                      </label>
                      {adminConfig?.hasOAuthClientSecret && (
                        <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
                          Encrypted secret stored
                        </span>
                      )}
                    </div>
                    <input
                      id="gh-oauth-secret"
                      type="password"
                      value={oauthClientSecret}
                      onChange={(e) => setOauthClientSecret(e.target.value)}
                      placeholder={
                        adminConfig?.hasOAuthClientSecret
                          ? "Leave blank to keep existing secret"
                          : "GitHub OAuth Client Secret"
                      }
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingOAuth}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {savingOAuth && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Save OAuth Settings
                </button>
              </form>

              {/* Web Push VAPID Keys (DB-stored, Encrypted, 1-Click Auto-Generate) */}
              <form
                onSubmit={handleSaveVapidConfig}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      PWA Web Push (VAPID Keys)
                    </h3>
                    <p className="mt-1 text-xs text-[var(--text-secondary)]">
                      Generate or paste VAPID keys to enable mobile/browser push notifications across the platform without modifying environment variables. Private key is encrypted at rest.
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                      adminConfig?.pushConfigured
                        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                        : "bg-zinc-500/10 text-[var(--text-secondary)]"
                    }`}
                  >
                    {adminConfig?.pushConfigured ? "Active" : "Not Configured"}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="vapid-pub"
                      className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                    >
                      VAPID Public Key
                    </label>
                    <input
                      id="vapid-pub"
                      type="text"
                      value={vapidPublicKeyInput}
                      onChange={(e) => setVapidPublicKeyInput(e.target.value)}
                      placeholder="Base64URL EC P-256 public key"
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-[11px] text-[var(--text-primary)] focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label
                        htmlFor="vapid-priv"
                        className="text-xs font-medium text-[var(--text-secondary)]"
                      >
                        VAPID Private Key
                      </label>
                      {adminConfig?.hasVapidPrivateKey && (
                        <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
                          Encrypted key stored
                        </span>
                      )}
                    </div>
                    <input
                      id="vapid-priv"
                      type="password"
                      value={vapidPrivateKeyInput}
                      onChange={(e) => setVapidPrivateKeyInput(e.target.value)}
                      placeholder={
                        adminConfig?.hasVapidPrivateKey
                          ? "Leave blank to keep existing key"
                          : "Base64URL private key"
                      }
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-[11px] text-[var(--text-primary)] focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="vapid-subject"
                    className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    VAPID Contact Subject (mailto: or https://)
                  </label>
                  <input
                    id="vapid-subject"
                    type="text"
                    value={vapidSubject}
                    onChange={(e) => setVapidSubject(e.target.value)}
                    placeholder="mailto:admin@example.com"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    disabled={savingVapid}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
                  >
                    {savingVapid && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Save VAPID Settings
                  </button>
                  <button
                    type="button"
                    disabled={generatingVapid}
                    onClick={handleGenerateVapidKeys}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)] disabled:opacity-60"
                  >
                    {generatingVapid ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <KeyRound className="h-3.5 w-3.5" />
                    )}
                    Auto-Generate VAPID Keys
                  </button>
                </div>
              </form>

              {/* Required Permissions & Webhook Setup */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    Required GitHub App Permissions & Webhook
                  </h3>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Webhook URL: <code className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px]">{webhookEndpoint}</code> · Subscribe to{" "}
                    <code className="text-[11px]">push</code>,{" "}
                    <code className="text-[11px]">pull_request</code>,{" "}
                    <code className="text-[11px]">pull_request_review</code>,{" "}
                    <code className="text-[11px]">create</code>,{" "}
                    <code className="text-[11px]">delete</code>,{" "}
                    <code className="text-[11px]">installation</code>, and{" "}
                    <code className="text-[11px]">installation_repositories</code>.
                  </p>
                </div>

                <div className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] text-xs">
                  {(adminConfig?.requiredPermissions ?? []).map((perm) => (
                    <div
                      key={perm.scope}
                      className="flex flex-col justify-between gap-1 p-3 sm:flex-row sm:items-center"
                    >
                      <div>
                        <p className="font-medium text-[var(--text-primary)]">
                          {perm.scope}
                        </p>
                        <p className="text-[11px] text-[var(--text-secondary)]">
                          {perm.reason}
                        </p>
                      </div>
                      <span className="w-fit shrink-0 rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)]">
                        {perm.access}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={disconnectDevOpen}
        onClose={() => setDisconnectDevOpen(false)}
        onConfirm={handleDisconnectDeveloperGitHub}
        title="Disconnect personal GitHub account?"
        description="You will no longer receive automatic GitHub branch write permissions when claiming new tickets until you reconnect via OAuth."
        confirmLabel="Disconnect"
        loading={disconnectingDev}
        variant="danger"
      />

      <ConfirmDialog
        open={disconnectAdminOpen}
        onClose={() => setDisconnectAdminOpen(false)}
        onConfirm={handleDisconnectAdminConfig}
        title="Disconnect Platform GitHub App?"
        description="This clears stored private keys and webhook secrets. Automatic repository, branch, and ruleset provisioning will pause until reconfigured."
        confirmLabel="Disconnect"
        loading={disconnectingAdmin}
        variant="danger"
      />
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center gap-2 py-8 text-xs text-[var(--text-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading settings...
        </div>
      }
    >
      <SettingsContent />
    </Suspense>
  );
}
