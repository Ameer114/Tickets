"use client";

import React, { useEffect } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { AssistantPanel } from "@/components/ai-assistant/assistant-panel";
import { AssistantProvider } from "@/components/ai-assistant/assistant-provider";
import { AssistantTrigger } from "@/components/ai-assistant/assistant-trigger";
import { useAuth } from "@/components/providers/AuthProvider";
import { Skeleton } from "@/components/ui/Skeleton";

export default function ProtectedAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, user, router]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen bg-[var(--bg-canvas)]">
        <div className="hidden w-64 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 lg:block">
          <Skeleton className="mb-6 h-8 w-36" />
          <div className="space-y-2.5">
            {Array.from({ length: 7 }).map((_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        </div>
        <div className="flex-1 p-6">
          <Skeleton className="mb-6 h-10 w-64" />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-28 w-full" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <AssistantProvider>
      <AppShell>{children}</AppShell>
      <AssistantTrigger />
      <AssistantPanel />
    </AssistantProvider>
  );
}
