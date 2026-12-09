"use client";

import React from "react";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { isPlatformAdmin } from "@/lib/permissions";

export function AdminGuard({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();

  if (!user || !isPlatformAdmin(user.globalRole)) {
    return (
      <div className="mx-auto max-w-md rounded-xl border border-red-200 bg-red-50/50 p-8 text-center dark:border-red-900/60 dark:bg-red-950/20">
        <ShieldAlert className="mx-auto mb-3 h-8 w-8 text-red-600 dark:text-red-400" />
        <h2 className="text-base font-semibold text-[var(--text-primary)]">
          Platform Admin Access Required
        </h2>
        <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
          Only users with the <span className="font-mono">PLATFORM_ADMIN</span>{" "}
          global role can access Administration.
        </p>
        <Link
          href="/"
          className="mt-4 inline-block rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
        >
          Return to Overview
        </Link>
      </div>
    );
  }

  return <>{children}</>;
}
