import { apiFetch } from "@/lib/api-client";

export const pushApi = {
  getStatus: () =>
    apiFetch<{ configured: boolean; publicKey: string | null }>(
      "/api/push/subscribe"
    ),

  subscribe: (subscription: PushSubscriptionJSON) =>
    apiFetch<{ message: string; id: string }>("/api/push/subscribe", {
      method: "POST",
      body: JSON.stringify({
        endpoint: subscription.endpoint,
        keys: subscription.keys,
      }),
    }),

  unsubscribe: (endpoint?: string) =>
    apiFetch<{ message: string }>("/api/push/subscribe", {
      method: "DELETE",
      body: endpoint ? JSON.stringify({ endpoint }) : undefined,
    }),
};
