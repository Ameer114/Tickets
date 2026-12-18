import crypto from "node:crypto";
import { resolvePublicOrigin } from "@/lib/oauth/config";

export function getTelegramBotToken(): string | null {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  return token && token.length > 10 ? token : null;
}

export function getTelegramBotUsername(): string | null {
  const raw = process.env.TELEGRAM_BOT_USERNAME?.trim();
  if (!raw) return null;
  const cleaned = raw.replace(/^@+/, "");
  return /^[A-Za-z0-9_]{3,64}$/.test(cleaned) ? cleaned : null;
}

export function getTelegramWebhookSecret(): string | null {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  return secret && secret.length >= 8 ? secret : null;
}

export function getAppBaseUrl(request?: Request): string {
  const raw = process.env.APP_BASE_URL?.trim();
  if (raw) {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.origin;
      }
    } catch {
      // Fall back to resolved public origin below
    }
  }
  return resolvePublicOrigin(request).replace(/\/+$/, "");
}

export function isPublicHttpsUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname !== "localhost" &&
      parsed.hostname !== "127.0.0.1" &&
      parsed.hostname !== "[::1]"
    );
  } catch {
    return false;
  }
}

export function isTelegramBotConfigured(): boolean {
  return Boolean(getTelegramBotToken() && getTelegramBotUsername());
}

export function verifyTelegramWebhookSecret(headerValue: string | null): boolean {
  const expected = getTelegramWebhookSecret();
  if (!expected || !headerValue) return false;

  const actualBuf = Buffer.from(headerValue.trim(), "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");

  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function getTelegramConfigStatus(request?: Request) {
  const hasBotToken = Boolean(getTelegramBotToken());
  const botUsername = getTelegramBotUsername();
  const hasWebhookSecret = Boolean(getTelegramWebhookSecret());

  return {
    configured: Boolean(hasBotToken && botUsername),
    hasBotToken,
    botUsername,
    hasWebhookSecret,
    appBaseUrl: getAppBaseUrl(request),
  };
}
