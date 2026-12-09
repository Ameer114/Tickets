"use client";

import React, { useEffect, useState } from "react";
import { Download, WifiOff, X } from "lucide-react";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export function PwaRegistrar() {
  const [offline, setOffline] = useState(false);
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [dismissedInstall, setDismissedInstall] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    Promise.resolve().then(() => {
      setOffline(!navigator.onLine);
    });

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { updateViaCache: "none" })
        .then((reg) => reg.update())
        .catch(() => {
          // Service worker registration failed (e.g. non-HTTPS dev host)
        });
    }

    const onOffline = () => setOffline(true);
    const onOnline = () => setOffline(false);
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    window.addEventListener("beforeinstallprompt", onBeforeInstall);

    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
    };
  }, []);

  const handleInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") {
      setInstallPrompt(null);
    }
  };

  return (
    <>
      {offline && (
        <div
          role="status"
          className="fixed inset-x-0 bottom-3 z-50 mx-auto flex max-w-md items-center gap-2.5 rounded-xl border border-amber-500/40 bg-zinc-900/95 px-4 py-2.5 text-xs text-amber-200 shadow-lg backdrop-blur"
        >
          <WifiOff className="h-4 w-4 shrink-0 text-amber-400" />
          <span>
            Offline mode — showing previously loaded shell. Claiming tickets and live updates require a connection.
          </span>
        </div>
      )}

      {!offline && installPrompt && !dismissedInstall && (
        <div className="fixed right-4 bottom-4 z-50 flex items-center gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs shadow-lg">
          <Download className="h-4 w-4 text-indigo-500" />
          <span className="font-medium text-[var(--text-primary)]">
            Install TrackFlow App
          </span>
          <button
            type="button"
            onClick={handleInstall}
            className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
          >
            Install
          </button>
          <button
            type="button"
            aria-label="Dismiss install prompt"
            onClick={() => setDismissedInstall(true)}
            className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </>
  );
}
