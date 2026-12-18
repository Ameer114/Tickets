import crypto from "node:crypto";
import { Prisma, type NotificationType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  getAppBaseUrl,
  getTelegramBotToken,
  getTelegramBotUsername,
  getTelegramConfigStatus,
  isPublicHttpsUrl,
} from "@/lib/telegram/config";
import {
  escapeTelegramHtml,
  sendTelegramMessage,
} from "@/lib/telegram/client";
import type { TelegramInlineKeyboardMarkup } from "@/lib/telegram/types";

const LINK_TOKEN_TTL_MS = 10 * 60 * 1000; // 10 minutes
const LINK_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

export function hashTelegramLinkToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export async function getTelegramConnectionStatus(
  userId: string,
  request?: Request
) {
  const config = getTelegramConfigStatus(request);
  const connection = await prisma.telegramConnection.findUnique({
    where: { userId },
    select: {
      id: true,
      telegramUserId: true,
      telegramUsername: true,
      firstName: true,
      lastName: true,
      notificationsEnabled: true,
      isActive: true,
      linkedAt: true,
      lastInteractionAt: true,
      lastError: true,
    },
  });

  return {
    ...config,
    connected: Boolean(connection && connection.isActive),
    connection: connection && connection.isActive ? connection : null,
  };
}

export async function createTelegramLinkingSession(
  userId: string,
  request?: Request
) {
  const botToken = getTelegramBotToken();
  const botUsername = getTelegramBotUsername();

  if (!botToken || !botUsername) {
    return {
      ok: false as const,
      status: 503,
      error:
        "Telegram bot is not configured yet. Configure TELEGRAM_BOT_TOKEN and TELEGRAM_BOT_USERNAME in the server environment.",
    };
  }

  const existing = await prisma.telegramConnection.findUnique({
    where: { userId },
    select: { id: true, isActive: true },
  });

  if (existing?.isActive) {
    return {
      ok: false as const,
      status: 409,
      error:
        "A Telegram account is already connected. Disconnect it first before linking a new one.",
    };
  }

  const rawToken = crypto.randomBytes(24).toString("base64url");
  const tokenHash = hashTelegramLinkToken(rawToken);
  const expiresAt = new Date(Date.now() + LINK_TOKEN_TTL_MS);

  await prisma.$transaction(async (tx) => {
    await tx.telegramLinkToken.deleteMany({
      where: {
        userId,
        consumedAt: null,
      },
    });

    await tx.telegramLinkToken.create({
      data: {
        tokenHash,
        userId,
        expiresAt,
      },
    });
  }, { maxWait: 10_000, timeout: 15_000 });

  const deepLink = `https://t.me/${botUsername}?start=${rawToken}`;
  const config = getTelegramConfigStatus(request);

  return {
    ok: true as const,
    deepLink,
    commandFallback: `/start ${rawToken}`,
    botUsername,
    expiresAt: expiresAt.toISOString(),
    expiresInSeconds: Math.floor(LINK_TOKEN_TTL_MS / 1000),
    appBaseUrl: config.appBaseUrl,
  };
}

export type ConsumeLinkTokenResult =
  | {
      ok: true;
      user: {
        id: string;
        name: string | null;
        email: string | null;
        globalRole: string;
      };
    }
  | {
      ok: false;
      reason:
        | "invalid_token"
        | "already_used"
        | "expired_token"
        | "telegram_already_linked"
        | "user_already_linked";
      message: string;
    };

export async function consumeTelegramLinkToken(params: {
  rawToken: string;
  telegramUserId: string;
  telegramChatId: string;
  telegramUsername?: string | null;
  firstName?: string | null;
  lastName?: string | null;
}): Promise<ConsumeLinkTokenResult> {
  const cleanToken = params.rawToken.trim();
  if (!LINK_TOKEN_PATTERN.test(cleanToken)) {
    return {
      ok: false,
      reason: "invalid_token",
      message:
        "Invalid Telegram linking token. Please generate a fresh link from Settings → Integrations.",
    };
  }

  const tokenHash = hashTelegramLinkToken(cleanToken);
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const tokenRecord = await tx.telegramLinkToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            globalRole: true,
          },
        },
      },
    });

    if (!tokenRecord) {
      return {
        ok: false,
        reason: "invalid_token",
        message:
          "Invalid or unrecognized linking token. Generate a new link from Settings → Integrations.",
      };
    }

    if (tokenRecord.consumedAt) {
      return {
        ok: false,
        reason: "already_used",
        message:
          "This linking token has already been used. Generate a new link from Settings → Integrations if needed.",
      };
    }

    if (tokenRecord.expiresAt <= now) {
      return {
        ok: false,
        reason: "expired_token",
        message:
          "This linking token has expired. Please return to Settings → Integrations and click Connect Telegram again.",
      };
    }

    const existingByTelegram = await tx.telegramConnection.findUnique({
      where: { telegramUserId: params.telegramUserId },
      select: { userId: true, isActive: true },
    });

    if (
      existingByTelegram &&
      existingByTelegram.isActive &&
      existingByTelegram.userId !== tokenRecord.userId
    ) {
      return {
        ok: false,
        reason: "telegram_already_linked",
        message:
          "This Telegram account is already linked to another platform user. Disconnect it there first.",
      };
    }

    const existingByUser = await tx.telegramConnection.findUnique({
      where: { userId: tokenRecord.userId },
      select: { telegramUserId: true, isActive: true },
    });

    if (
      existingByUser &&
      existingByUser.isActive &&
      existingByUser.telegramUserId !== params.telegramUserId
    ) {
      return {
        ok: false,
        reason: "user_already_linked",
        message:
          "Your platform account is already linked to another Telegram account. Disconnect it from Settings → Integrations first.",
      };
    }

    // Atomic single-use token claim
    const claimed = await tx.telegramLinkToken.updateMany({
      where: {
        id: tokenRecord.id,
        consumedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        consumedAt: now,
      },
    });

    if (claimed.count === 0) {
      return {
        ok: false,
        reason: "already_used",
        message:
          "This linking token is no longer valid. Please request a new link from Settings → Integrations.",
      };
    }

    await tx.telegramConnection.upsert({
      where: { userId: tokenRecord.userId },
      create: {
        userId: tokenRecord.userId,
        telegramUserId: params.telegramUserId,
        telegramChatId: params.telegramChatId,
        telegramUsername: params.telegramUsername ?? null,
        firstName: params.firstName ?? null,
        lastName: params.lastName ?? null,
        notificationsEnabled: true,
        isActive: true,
        linkedAt: now,
        lastInteractionAt: now,
        lastError: null,
      },
      update: {
        telegramUserId: params.telegramUserId,
        telegramChatId: params.telegramChatId,
        telegramUsername: params.telegramUsername ?? null,
        firstName: params.firstName ?? null,
        lastName: params.lastName ?? null,
        notificationsEnabled: true,
        isActive: true,
        linkedAt: now,
        lastInteractionAt: now,
        lastError: null,
      },
    });

    return {
      ok: true,
      user: tokenRecord.user,
    };
  }, { maxWait: 10_000, timeout: 15_000 });
}

export async function updateTelegramNotificationPreference(
  userId: string,
  notificationsEnabled: boolean
) {
  const existing = await prisma.telegramConnection.findUnique({
    where: { userId },
    select: { id: true, isActive: true },
  });

  if (!existing || !existing.isActive) {
    return {
      ok: false as const,
      status: 404,
      error: "No active Telegram connection found for this account.",
    };
  }

  const updated = await prisma.telegramConnection.update({
    where: { userId },
    data: { notificationsEnabled },
    select: {
      id: true,
      telegramUserId: true,
      telegramUsername: true,
      firstName: true,
      lastName: true,
      notificationsEnabled: true,
      isActive: true,
      linkedAt: true,
      lastInteractionAt: true,
      lastError: true,
    },
  });

  return {
    ok: true as const,
    connection: updated,
  };
}

export async function disconnectTelegramAccount(userId: string) {
  const existing = await prisma.telegramConnection.findUnique({
    where: { userId },
    select: { id: true },
  });

  await prisma.$transaction([
    prisma.telegramConnection.deleteMany({ where: { userId } }),
    prisma.telegramLinkToken.deleteMany({ where: { userId } }),
  ]);

  return {
    ok: true as const,
    disconnected: Boolean(existing),
  };
}

export async function resolveLinkedPlatformUser(
  telegramUserId: string,
  telegramChatId?: string
) {
  const connection = await prisma.telegramConnection.findUnique({
    where: { telegramUserId },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          globalRole: true,
        },
      },
    },
  });

  if (!connection || !connection.isActive) {
    return null;
  }

  // Non-blocking activity timestamp + chatId sync
  void prisma.telegramConnection
    .update({
      where: { id: connection.id },
      data: {
        lastInteractionAt: new Date(),
        ...(telegramChatId && telegramChatId !== connection.telegramChatId
          ? { telegramChatId }
          : {}),
      },
    })
    .catch(() => {});

  return {
    connection,
    user: connection.user,
  };
}

export async function claimTelegramWebhookUpdate(params: {
  updateId: number;
  chatId?: string | null;
  telegramUserId?: string | null;
}): Promise<boolean> {
  try {
    await prisma.telegramProcessedUpdate.create({
      data: {
        updateId: String(params.updateId),
        chatId: params.chatId ?? null,
        telegramUserId: params.telegramUserId ?? null,
      },
    });
    return true;
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      return false;
    }
    throw err;
  }
}

export type TelegramTicketNotificationPayload = {
  userId: string;
  type: NotificationType;
  title: string;
  message?: string | null;
  link?: string | null;
};

export async function sendTelegramTicketNotifications(
  notifications: TelegramTicketNotificationPayload[]
): Promise<{ attempted: number; sent: number; failed: number }> {
  const eligible = notifications.filter((n) => n.type === "TICKET_ASSIGNED");
  if (eligible.length === 0) {
    return { attempted: 0, sent: 0, failed: 0 };
  }

  if (!getTelegramBotToken()) {
    return { attempted: 0, sent: 0, failed: 0 };
  }

  const userIds = Array.from(new Set(eligible.map((n) => n.userId)));
  const connections = await prisma.telegramConnection.findMany({
    where: {
      userId: { in: userIds },
      isActive: true,
      notificationsEnabled: true,
    },
    select: {
      id: true,
      userId: true,
      telegramChatId: true,
    },
  });

  const connByUser = new Map(connections.map((c) => [c.userId, c]));
  const appBase = getAppBaseUrl();
  let attempted = 0;
  let sent = 0;
  let failed = 0;

  for (const item of eligible) {
    const conn = connByUser.get(item.userId);
    if (!conn) continue;

    attempted++;
    const fullUrl =
      item.link && item.link.startsWith("/")
        ? `${appBase}${item.link}`
        : item.link || appBase;

    const lines = [
      `<b>${escapeTelegramHtml(item.title)}</b>`,
      item.message ? escapeTelegramHtml(item.message) : null,
      !isPublicHttpsUrl(fullUrl)
        ? `\nLink: <code>${escapeTelegramHtml(fullUrl)}</code>`
        : null,
    ].filter(Boolean);

    const replyMarkup: TelegramInlineKeyboardMarkup | undefined =
      isPublicHttpsUrl(fullUrl)
        ? {
            inline_keyboard: [
              [{ text: "Open in Tickets", url: fullUrl }],
            ],
          }
        : undefined;

    try {
      const result = await sendTelegramMessage({
        chatId: conn.telegramChatId,
        text: lines.join("\n"),
        replyMarkup,
      });

      if (result.ok) {
        sent++;
      } else {
        failed++;
        console.warn(
          `[Telegram Notification] Delivery failed for user=${conn.userId}: ${result.error}`
        );
        await prisma.telegramConnection
          .update({
            where: { id: conn.id },
            data: {
              lastError: result.blocked
                ? `Bot blocked or chat unreachable: ${result.error}`
                : result.error,
            },
          })
          .catch(() => {});
      }
    } catch (err) {
      failed++;
      console.error(
        `[Telegram Notification] Unexpected error for user=${conn.userId}:`,
        err instanceof Error ? err.message : "Unknown error"
      );
    }
  }

  return { attempted, sent, failed };
}
