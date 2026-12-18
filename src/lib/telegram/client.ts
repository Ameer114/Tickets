import { getTelegramBotToken } from "./config";
import type { TelegramInlineKeyboardMarkup } from "./types";

const TELEGRAM_API_BASE = "https://api.telegram.org";

export type TelegramApiCallResult<T = unknown> =
  | { ok: true; result: T }
  | {
      ok: false;
      error: string;
      status?: number;
      blocked?: boolean;
    };

export function escapeTelegramHtml(input: string | null | undefined): string {
  if (!input) return "";
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function sanitizeTelegramError(message: string, token: string): string {
  return token ? message.replaceAll(token, "[REDACTED]") : message;
}

function isBlockedDeliveryError(status: number, description: string): boolean {
  if (status === 403) return true;
  const lower = description.toLowerCase();
  return (
    lower.includes("bot was blocked") ||
    lower.includes("user is deactivated") ||
    lower.includes("chat not found") ||
    lower.includes("forbidden")
  );
}

export async function callTelegramApi<T = unknown>(
  method: string,
  payload: Record<string, unknown>
): Promise<TelegramApiCallResult<T>> {
  const token = getTelegramBotToken();
  if (!token) {
    return {
      ok: false,
      error: "Telegram bot token is not configured.",
    };
  }

  try {
    const response = await fetch(`${TELEGRAM_API_BASE}/bot${token}/${method}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });

    const data = (await response.json().catch(() => null)) as
      | { ok?: boolean; result?: T; description?: string; error_code?: number }
      | null;

    if (!response.ok || !data?.ok) {
      const desc = sanitizeTelegramError(
        data?.description || `Telegram API HTTP ${response.status}`,
        token
      );
      const status = data?.error_code ?? response.status;
      return {
        ok: false,
        status,
        blocked: isBlockedDeliveryError(status, desc),
        error: desc,
      };
    }

    return {
      ok: true,
      result: data.result as T,
    };
  } catch (err) {
    const rawMsg =
      err instanceof Error ? err.message : "Telegram API network error";
    return {
      ok: false,
      error: sanitizeTelegramError(rawMsg, token),
    };
  }
}

export async function sendTelegramMessage(params: {
  chatId: string | number;
  text: string;
  replyMarkup?: TelegramInlineKeyboardMarkup;
  disableWebPagePreview?: boolean;
}) {
  return callTelegramApi("sendMessage", {
    chat_id: params.chatId,
    text: params.text,
    parse_mode: "HTML",
    disable_web_page_preview: params.disableWebPagePreview ?? true,
    ...(params.replyMarkup ? { reply_markup: params.replyMarkup } : {}),
  });
}

export async function editTelegramMessageText(params: {
  chatId: string | number;
  messageId: number;
  text: string;
  replyMarkup?: TelegramInlineKeyboardMarkup;
  disableWebPagePreview?: boolean;
}) {
  return callTelegramApi("editMessageText", {
    chat_id: params.chatId,
    message_id: params.messageId,
    text: params.text,
    parse_mode: "HTML",
    disable_web_page_preview: params.disableWebPagePreview ?? true,
    ...(params.replyMarkup ? { reply_markup: params.replyMarkup } : {}),
  });
}

export async function answerTelegramCallbackQuery(params: {
  callbackQueryId: string;
  text?: string;
  showAlert?: boolean;
}) {
  return callTelegramApi("answerCallbackQuery", {
    callback_query_id: params.callbackQueryId,
    ...(params.text ? { text: params.text.slice(0, 200) } : {}),
    ...(params.showAlert !== undefined ? { show_alert: params.showAlert } : {}),
  });
}
