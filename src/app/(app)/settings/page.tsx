"use client";

import React from "react";
import { Moon, Sun } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useTheme } from "@/components/providers/ThemeProvider";
import { GlobalRoleBadge } from "@/components/ui/Badge";

export default function SettingsPage() {
  const { user } = useAuth();
  const { theme, setTheme } = useTheme();

  if (!user) return null;

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          Settings
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Manage your appearance preferences and view account details.
        </p>
      </div>

      {/* Account Information */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">
          Account Profile
        </h2>
        <dl className="mt-4 space-y-3 text-xs">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
            <dt className="text-[var(--text-secondary)]">Name</dt>
            <dd className="font-medium text-[var(--text-primary)]">
              {user.name || "—"}
            </dd>
          </div>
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
          Note: Profile editing and password-change endpoints are not yet
          implemented on the backend.
        </p>
      </div>

      {/* Theme Preference */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">
          Appearance
        </h2>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          Choose between Light and Dark mode.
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
    </div>
  );
}
