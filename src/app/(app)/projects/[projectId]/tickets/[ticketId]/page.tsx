"use client";

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

export default function TicketNotificationRedirectPage() {
  const params = useParams<{ projectId: string; ticketId: string }>();
  const router = useRouter();

  useEffect(() => {
    router.replace(
      `/projects/${params.projectId}?tab=board&ticket=${params.ticketId}`
    );
  }, [params.projectId, params.ticketId, router]);

  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      <div className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
        <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
        Opening ticket...
      </div>
    </div>
  );
}
