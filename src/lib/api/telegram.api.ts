import { apiFetch } from "@/lib/api-client";

export type TelegramConnectionInfo = {
  id: string;
  telegramUserId: string;
  telegramUsername: string | null;
  firstName: string | null;
  lastName: string | null;
  notificationsEnabled: boolean;
  isActive: boolean;
  linkedAt: string;
  lastInteractionAt: string | null;
  lastError: string | null;
};

export type TelegramStatusResponse = {
  configured: boolean;
  hasBotToken: boolean;
  botUsername: string | null;
  hasWebhookSecret: boolean;
  appBaseUrl: string;
  connected: boolean;
  connection: TelegramConnectionInfo | null;
};

export type TelegramLinkSessionResponse = {
  deepLink: string;
  commandFallback: string;
  botUsername: string;
  expiresAt: string;
  expiresInSeconds: number;
};

export const telegramApi = {
  getStatus: () =>
    apiFetch<TelegramStatusResponse>("/api/integrations/telegram/status"),

  createLinkSession: () =>
    apiFetch<TelegramLinkSessionResponse>("/api/integrations/telegram/link", {
      method: "POST",
    }),

  updatePreferences: (notificationsEnabled: boolean) =>
    apiFetch<{ message: string; connection: TelegramConnectionInfo }>(
      "/api/integrations/telegram/status",
      {
        method: "PATCH",
        body: JSON.stringify({ notificationsEnabled }),
      }
    ),

  disconnect: () =>
    apiFetch<{ message: string }>("/api/integrations/telegram/status", {
      method: "DELETE",
    }),
};
