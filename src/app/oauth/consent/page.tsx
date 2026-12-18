"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Kanban,
  Loader2,
  ShieldCheck,
  XCircle,
} from "lucide-react";

type ConsentPreview = {
  user: {
    id: string;
    name: string | null;
    email: string | null;
    globalRole: string;
  };
  client: {
    clientId: string;
    clientName: string;
    clientUri: string | null;
    isCimd: boolean;
  };
  redirectUri: string;
  scopes: Array<{ scope: string; description: string }>;
  resource: string | null;
  state: string | null;
};

function ConsentContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<ConsentPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<"approve" | "deny" | null>(null);

  const clientId = searchParams.get("client_id") ?? "";
  const redirectUri = searchParams.get("redirect_uri") ?? "";
  const codeChallenge = searchParams.get("code_challenge") ?? "";
  const codeChallengeMethod = searchParams.get("code_challenge_method") ?? "";
  const scope = searchParams.get("scope") ?? "";
  const resource = searchParams.get("resource");
  const state = searchParams.get("state");

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(searchParams.toString());
    params.set("preview", "1");

    fetch(`/api/oauth/authorize?${params.toString()}`, {
      credentials: "include",
    })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!active) return;

        if (res.status === 401 && data?.loginUrl) {
          router.replace(data.loginUrl);
          return;
        }
        if (!res.ok) {
          setError(
            data?.error_description ||
              "This authorization request is invalid or incomplete."
          );
          setLoading(false);
          return;
        }
        setPreview(data as ConsentPreview);
        setLoading(false);
      })
      .catch(() => {
        if (active) {
          setError("Unable to verify authorization request.");
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [router, searchParams]);

  const submitDecision = async (decision: "approve" | "deny") => {
    setSubmitting(decision);
    setError(null);
    try {
      const res = await fetch("/api/oauth/authorize", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          clientId,
          redirectUri,
          codeChallenge,
          codeChallengeMethod,
          scope,
          resource,
          state,
        }),
      });
      const data = await res.json().catch(() => null);
      if (data?.redirectTo) {
        window.location.href = data.redirectTo;
        return;
      }
      if (!res.ok) {
        setError(
          data?.error_description || "Authorization failed. Please try again."
        );
        setSubmitting(null);
      }
    } catch {
      setError("Network error while submitting authorization decision.");
      setSubmitting(null);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)]">
        <div className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
          Verifying authorization request...
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col justify-center bg-[var(--bg-canvas)] px-4 py-12">
      <div className="mx-auto w-full max-w-lg rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white">
            <Kanban className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-[var(--text-primary)]">
              Connect {preview?.client.clientName || "External Application"} to Project Management
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              OAuth 2.1 + PKCE Authorization Request
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {preview && (
          <div className="mt-5 space-y-5">
            {/* Authenticated account card */}
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5 text-xs">
              <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                Signing in as
              </p>
              <div className="mt-1 flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-[var(--text-primary)]">
                    {preview.user.name || preview.user.email}
                  </p>
                  {preview.user.name && preview.user.email && (
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {preview.user.email}
                    </p>
                  )}
                </div>
                <span className="rounded-full bg-[var(--bg-surface)] px-2.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-secondary)]">
                  {preview.user.globalRole}
                </span>
              </div>
            </div>

            {/* Client identity */}
            <div className="rounded-xl border border-[var(--border-subtle)] p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[var(--text-primary)]">
                  {preview.client.clientName}
                </span>
                {preview.client.isCimd && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                    <ShieldCheck className="h-3 w-3" /> Verified Metadata Client
                  </span>
                )}
              </div>
              {preview.client.clientUri && (
                <a
                  href={preview.client.clientUri}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-flex items-center gap-1 text-[11px] text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  {preview.client.clientUri}
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
              <p className="mt-1.5 break-all font-mono text-[10px] text-[var(--text-muted)]">
                Callback: {preview.redirectUri}
              </p>
            </div>

            {/* Requested permissions */}
            <div>
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                {preview.client.clientName} is requesting permission to:
              </p>
              <ul className="mt-2.5 space-y-2">
                {preview.scopes.map((item) => (
                  <li
                    key={item.scope}
                    className="flex items-start gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 text-xs"
                  >
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                    <div>
                      <p className="font-mono text-[11px] font-semibold text-[var(--text-primary)]">
                        {item.scope}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                        {item.description}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <p className="text-[11px] text-[var(--text-muted)]">
              Access strictly follows your existing project memberships and roles. You can revoke this connection at any time in{" "}
              <span className="font-medium text-[var(--text-secondary)]">
                Settings → Connected Applications
              </span>
              .
            </p>

            {/* Explicit Allow / Deny */}
            <div className="flex flex-col-reverse gap-2.5 pt-1 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={submitting !== null}
                onClick={() => submitDecision("deny")}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-subtle)] disabled:opacity-50"
              >
                {submitting === "deny" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <XCircle className="h-4 w-4 text-[var(--text-muted)]" />
                )}
                Deny access
              </button>
              <button
                type="button"
                disabled={submitting !== null}
                onClick={() => submitDecision("approve")}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
              >
                {submitting === "approve" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
                Allow access
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function OAuthConsentPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)]">
          <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
        </div>
      }
    >
      <ConsentContent />
    </Suspense>
  );
}
