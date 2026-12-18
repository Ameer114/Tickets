import { prisma } from "@/lib/prisma";
import { getProjects } from "@/services/project.service";
import {
  claimTicket,
  getAvailableTickets,
  getProjectTickets,
  getTicketById,
} from "@/services/ticket.service";
import { syncTicketBranchPermissions } from "@/services/github-provisioning.service";
import {
  claimTelegramWebhookUpdate,
  consumeTelegramLinkToken,
  resolveLinkedPlatformUser,
} from "@/services/telegram.service";
import {
  answerTelegramCallbackQuery,
  editTelegramMessageText,
  escapeTelegramHtml,
  sendTelegramMessage,
} from "./client";
import { getAppBaseUrl, isPublicHttpsUrl } from "./config";
import type {
  TelegramCallbackQueryPayload,
  TelegramInlineKeyboardButton,
  TelegramInlineKeyboardMarkup,
  TelegramMessagePayload,
  TelegramUpdatePayload,
} from "./types";

const PAGE_SIZE = 10;
const TICKET_KEY_PATTERN = /^[A-Z][A-Z0-9]{0,15}-\d+$/;

// Per-user sliding window rate limiter for incoming bot commands/callbacks
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_EVENTS = 25;
const rateBuckets = new Map<string, number[]>();

export function checkTelegramRateLimit(telegramUserId: string): boolean {
  const now = Date.now();
  const timestamps = rateBuckets.get(telegramUserId) ?? [];
  const recent = timestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX_EVENTS) {
    rateBuckets.set(telegramUserId, recent);
    return false;
  }
  recent.push(now);
  rateBuckets.set(telegramUserId, recent);
  return true;
}

function buildNavRow(): TelegramInlineKeyboardButton[] {
  return [
    { text: "📋 My Tasks", callback_data: "mytasks:0" },
    { text: "🎯 Available", callback_data: "available:0" },
    { text: "❓ Help", callback_data: "help" },
  ];
}

function getUnlinkedText(appBase: string): string {
  const settingsUrl = `${appBase}/settings?tab=integrations`;
  return [
    `<b>Welcome to Tickets Bot</b>`,
    ``,
    `Your Telegram account is not linked to a platform account yet.`,
    ``,
    `<b>How to connect:</b>`,
    `1. Sign in to the web app`,
    `2. Open <b>Settings → Integrations</b>`,
    `3. Click <b>Connect Telegram</b> and open the generated link`,
    !isPublicHttpsUrl(settingsUrl)
      ? `\nSettings URL: <code>${escapeTelegramHtml(settingsUrl)}</code>`
      : null,
  ]
    .filter((v) => v !== null)
    .join("\n");
}

function getUnlinkedMarkup(appBase: string): TelegramInlineKeyboardMarkup | undefined {
  const settingsUrl = `${appBase}/settings?tab=integrations`;
  if (!isPublicHttpsUrl(settingsUrl)) {
    return {
      inline_keyboard: [[{ text: "❓ Help", callback_data: "help" }]],
    };
  }
  return {
    inline_keyboard: [
      [{ text: "🔗 Open Settings → Integrations", url: settingsUrl }],
      [{ text: "❓ Help", callback_data: "help" }],
    ],
  };
}

function getHelpText(): string {
  return [
    `<b>Tickets Bot — Commands</b>`,
    ``,
    `/start — Link account or view your connection status`,
    `/help — Show available commands`,
    `/mytasks — List tickets assigned to you`,
    `/available — List unassigned tickets you can claim`,
    `/claim <code>TICKET_KEY</code> — Claim an available ticket (e.g. <code>/claim BV-12</code>)`,
    `/ticket <code>TICKET_KEY</code> — View ticket details (e.g. <code>/ticket BV-12</code>)`,
  ].join("\n");
}

function formatPriorityBadge(priority: string): string {
  switch (priority) {
    case "URGENT":
      return "🔴 URGENT";
    case "HIGH":
      return "🟠 HIGH";
    case "MEDIUM":
      return "🟡 MEDIUM";
    default:
      return "🟢 LOW";
  }
}

async function resolveAccessibleTicketByKey(userId: string, rawKey: string) {
  const key = rawKey.trim().toUpperCase();
  if (!TICKET_KEY_PATTERN.test(key)) {
    return {
      ok: false as const,
      error:
        "Invalid ticket key format. Example usage: <code>BV-12</code>",
    };
  }

  const ticket = await prisma.ticket.findFirst({
    where: {
      key: { equals: key, mode: "insensitive" },
      project: {
        members: {
          some: { userId },
        },
      },
    },
    select: {
      id: true,
      key: true,
      title: true,
      status: true,
      projectId: true,
      createdById: true,
      assigneeId: true,
      project: {
        select: {
          id: true,
          name: true,
          projectKey: true,
        },
      },
    },
  });

  if (!ticket) {
    return {
      ok: false as const,
      error: `Ticket <b>${escapeTelegramHtml(key)}</b> was not found or you do not have access to its project.`,
    };
  }

  const membership = await prisma.projectMember.findUnique({
    where: {
      userId_projectId: { userId, projectId: ticket.projectId },
    },
    select: { role: true },
  });

  if (!membership) {
    return {
      ok: false as const,
      error: `You are not a member of project ${escapeTelegramHtml(ticket.project.name)}.`,
    };
  }

  return { ok: true as const, ticket, membership };
}

async function buildMyTasksView(userId: string, page: number) {
  const projects = await getProjects(userId);
  if (projects.length === 0) {
    return {
      text: `<b>My Tasks</b>\n\nYou do not belong to any projects yet.`,
      replyMarkup: { inline_keyboard: [buildNavRow()] } satisfies TelegramInlineKeyboardMarkup,
    };
  }

  const results = await Promise.all(
    projects.map(async (project) => {
      const res = await getProjectTickets(project.id, userId);
      if ("error" in res) return [];
      return res.tickets
        .filter((t) => t.assigneeId === userId)
        .map((t) => ({
          id: t.id,
          key: t.key,
          title: t.title,
          status: t.status,
          priority: t.priority,
          updatedAt: new Date(t.updatedAt).getTime(),
          projectName: project.name,
          projectKey: project.projectKey,
        }));
    })
  );

  const allAssigned = results.flat().sort((a, b) => {
    const aDone = a.status === "DONE" || a.status === "CANCELLED" ? 1 : 0;
    const bDone = b.status === "DONE" || b.status === "CANCELLED" ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;
    return b.updatedAt - a.updatedAt;
  });

  if (allAssigned.length === 0) {
    return {
      text: `<b>My Tasks</b>\n\nYou have no assigned tickets right now.`,
      replyMarkup: { inline_keyboard: [buildNavRow()] } satisfies TelegramInlineKeyboardMarkup,
    };
  }

  const totalPages = Math.max(1, Math.ceil(allAssigned.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const slice = allAssigned.slice(
    safePage * PAGE_SIZE,
    (safePage + 1) * PAGE_SIZE
  );

  const lines = [
    `<b>My Tasks (${allAssigned.length})</b> — Page ${safePage + 1}/${totalPages}`,
    ``,
    ...slice.map(
      (t, idx) =>
        `${safePage * PAGE_SIZE + idx + 1}. <b>${escapeTelegramHtml(t.key)}</b> — ${escapeTelegramHtml(t.title)}\n   📁 ${escapeTelegramHtml(t.projectName)} · <b>${t.status}</b> · ${formatPriorityBadge(t.priority)}`
    ),
  ];

  const keyboardRows: TelegramInlineKeyboardButton[][] = [];
  for (let i = 0; i < slice.length; i += 2) {
    const pair = slice.slice(i, i + 2).map((t) => ({
      text: `🔍 ${t.key}`,
      callback_data: `ticket:${t.key}`,
    }));
    keyboardRows.push(pair);
  }

  if (totalPages > 1) {
    const pageRow: TelegramInlineKeyboardButton[] = [];
    if (safePage > 0) {
      pageRow.push({
        text: "⬅️ Previous",
        callback_data: `mytasks:${safePage - 1}`,
      });
    }
    if (safePage < totalPages - 1) {
      pageRow.push({
        text: "Next ➡️",
        callback_data: `mytasks:${safePage + 1}`,
      });
    }
    if (pageRow.length > 0) keyboardRows.push(pageRow);
  }

  keyboardRows.push(buildNavRow());

  return {
    text: lines.join("\n"),
    replyMarkup: { inline_keyboard: keyboardRows } satisfies TelegramInlineKeyboardMarkup,
  };
}

async function buildAvailableTasksView(userId: string, page: number) {
  const memberships = await prisma.projectMember.findMany({
    where: { userId },
    include: {
      project: {
        select: { id: true, name: true, projectKey: true },
      },
    },
  });

  if (memberships.length === 0) {
    return {
      text: `<b>Available Tasks</b>\n\nYou are not a member of any projects yet.`,
      replyMarkup: { inline_keyboard: [buildNavRow()] } satisfies TelegramInlineKeyboardMarkup,
    };
  }

  const developerMemberships = memberships.filter(
    (m) => m.role === "DEVELOPER"
  );

  if (developerMemberships.length === 0) {
    return {
      text: `<b>Available Tasks</b>\n\nOnly project members with the <b>DEVELOPER</b> role can view and claim available tickets.`,
      replyMarkup: { inline_keyboard: [buildNavRow()] } satisfies TelegramInlineKeyboardMarkup,
    };
  }

  const perProject = await Promise.all(
    developerMemberships.map(async (m) => {
      const res = await getAvailableTickets(m.projectId, userId);
      if ("error" in res) return [];
      return res.tickets
        .filter((t) => t.status !== "DONE" && t.status !== "CANCELLED")
        .map((t) => ({
          id: t.id,
          key: t.key,
          title: t.title,
          status: t.status,
          priority: t.priority,
          createdAt: new Date(t.createdAt).getTime(),
          projectName: m.project.name,
          projectKey: m.project.projectKey,
        }));
    })
  );

  const priorityRank: Record<string, number> = {
    URGENT: 4,
    HIGH: 3,
    MEDIUM: 2,
    LOW: 1,
  };

  const allAvailable = perProject.flat().sort((a, b) => {
    const diff = (priorityRank[b.priority] ?? 0) - (priorityRank[a.priority] ?? 0);
    if (diff !== 0) return diff;
    return a.createdAt - b.createdAt;
  });

  if (allAvailable.length === 0) {
    return {
      text: `<b>Available Tasks</b>\n\nThere are currently no unassigned open tickets across your Developer projects.`,
      replyMarkup: { inline_keyboard: [buildNavRow()] } satisfies TelegramInlineKeyboardMarkup,
    };
  }

  const totalPages = Math.max(1, Math.ceil(allAvailable.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const slice = allAvailable.slice(
    safePage * PAGE_SIZE,
    (safePage + 1) * PAGE_SIZE
  );

  const lines = [
    `<b>Available Tasks (${allAvailable.length})</b> — Page ${safePage + 1}/${totalPages}`,
    ``,
    ...slice.map(
      (t, idx) =>
        `${safePage * PAGE_SIZE + idx + 1}. <b>${escapeTelegramHtml(t.key)}</b> — ${escapeTelegramHtml(t.title)}\n   📁 ${escapeTelegramHtml(t.projectName)} · ${formatPriorityBadge(t.priority)} · <b>${t.status}</b>`
    ),
  ];

  const keyboardRows: TelegramInlineKeyboardButton[][] = slice.map((t) => [
    { text: `✋ Claim ${t.key}`, callback_data: `claim:${t.key}` },
    { text: `🔍 View ${t.key}`, callback_data: `ticket:${t.key}` },
  ]);

  if (totalPages > 1) {
    const pageRow: TelegramInlineKeyboardButton[] = [];
    if (safePage > 0) {
      pageRow.push({
        text: "⬅️ Previous",
        callback_data: `available:${safePage - 1}`,
      });
    }
    if (safePage < totalPages - 1) {
      pageRow.push({
        text: "Next ➡️",
        callback_data: `available:${safePage + 1}`,
      });
    }
    if (pageRow.length > 0) keyboardRows.push(pageRow);
  }

  keyboardRows.push(buildNavRow());

  return {
    text: lines.join("\n"),
    replyMarkup: { inline_keyboard: keyboardRows } satisfies TelegramInlineKeyboardMarkup,
  };
}

async function executeTicketClaimForUser(userId: string, rawKey: string) {
  const resolved = await resolveAccessibleTicketByKey(userId, rawKey);
  if (!resolved.ok) {
    return { ok: false as const, message: resolved.error };
  }

  const { ticket, membership } = resolved;

  if (membership.role !== "DEVELOPER") {
    return {
      ok: false as const,
      message:
        "Only project members with the <b>DEVELOPER</b> role can claim tickets.",
    };
  }

  if (ticket.status === "DONE" || ticket.status === "CANCELLED") {
    return {
      ok: false as const,
      message: `Ticket <b>${escapeTelegramHtml(ticket.key)}</b> is ${ticket.status} and cannot be claimed.`,
    };
  }

  const claimRes = await claimTicket(ticket.projectId, ticket.id, userId);
  if ("error" in claimRes || !claimRes.ticket) {
    return {
      ok: false as const,
      message: escapeTelegramHtml(
        ("error" in claimRes ? claimRes.error : undefined) ??
          "Could not claim ticket."
      ),
    };
  }

  let githubNote = "";
  try {
    const ghPerm = (await syncTicketBranchPermissions({
      projectId: ticket.projectId,
      ticketId: ticket.id,
      previousAssigneeId: null,
      newAssigneeId: userId,
      actorUserId: userId,
    })) as { status?: string; message?: string } | null;

    if (ghPerm?.status === "ACTIVE") {
      githubNote = "\nGitHub Branch Access: Granted";
    } else if (ghPerm?.status === "PENDING") {
      githubNote =
        "\nGitHub Branch Access: Pending (connect GitHub in Settings → Integrations)";
    }
  } catch (err) {
    console.error(
      "[Telegram Claim] GitHub branch permission sync error:",
      err instanceof Error ? err.message : "Unknown error"
    );
  }

  const claimed = claimRes.ticket;
  const text = [
    `✅ <b>Successfully claimed ${escapeTelegramHtml(claimed.key)}!</b>`,
    ``,
    `<b>Title:</b> ${escapeTelegramHtml(claimed.title)}`,
    `<b>Project:</b> ${escapeTelegramHtml(ticket.project.name)}`,
    `<b>Status:</b> ${claimed.status}${githubNote}`,
  ].join("\n");

  const replyMarkup: TelegramInlineKeyboardMarkup = {
    inline_keyboard: [
      [{ text: `🔍 View ${claimed.key}`, callback_data: `ticket:${claimed.key}` }],
      buildNavRow(),
    ],
  };

  return { ok: true as const, text, replyMarkup, key: claimed.key };
}

async function buildTicketDetailView(
  userId: string,
  rawKey: string,
  appBase: string
) {
  const resolved = await resolveAccessibleTicketByKey(userId, rawKey);
  if (!resolved.ok) {
    return {
      text: resolved.error,
      replyMarkup: { inline_keyboard: [buildNavRow()] } satisfies TelegramInlineKeyboardMarkup,
    };
  }

  const { ticket: ref, membership } = resolved;
  const detailRes = await getTicketById(ref.projectId, ref.id, userId);

  if ("error" in detailRes || !detailRes.ticket) {
    return {
      text: escapeTelegramHtml(
        ("error" in detailRes ? detailRes.error : undefined) ??
          "Ticket not found."
      ),
      replyMarkup: { inline_keyboard: [buildNavRow()] } satisfies TelegramInlineKeyboardMarkup,
    };
  }

  const t = detailRes.ticket;
  const assigneeLabel = t.assignee
    ? t.assignee.name || t.assignee.email || "Assigned"
    : "Unassigned";
  const createdDate = new Date(t.createdAt).toISOString().slice(0, 10);
  const rawDesc = (t.description || "No description provided.").trim();
  const shortDesc =
    rawDesc.length > 600 ? `${rawDesc.slice(0, 597)}...` : rawDesc;
  const ticketUrl = `${appBase}/projects/${ref.projectId}/tickets/${t.id}`;

  const lines = [
    `🎫 <b>${escapeTelegramHtml(t.key)}</b> — ${escapeTelegramHtml(t.title)}`,
    ``,
    `<b>Project:</b> ${escapeTelegramHtml(ref.project.name)} (${escapeTelegramHtml(ref.project.projectKey)})`,
    `<b>Status:</b> ${t.status}`,
    `<b>Priority:</b> ${formatPriorityBadge(t.priority)}`,
    `<b>Assignee:</b> ${escapeTelegramHtml(assigneeLabel)}`,
    `<b>Created:</b> ${createdDate}`,
    ``,
    `<b>Description:</b>`,
    escapeTelegramHtml(shortDesc),
    !isPublicHttpsUrl(ticketUrl)
      ? `\nOpen in web: <code>${escapeTelegramHtml(ticketUrl)}</code>`
      : null,
  ].filter((v) => v !== null);

  const rows: TelegramInlineKeyboardButton[][] = [];

  const actionRow: TelegramInlineKeyboardButton[] = [];
  if (isPublicHttpsUrl(ticketUrl)) {
    actionRow.push({ text: "🔗 Open Ticket", url: ticketUrl });
  }
  if (
    !t.assigneeId &&
    t.status !== "DONE" &&
    t.status !== "CANCELLED" &&
    membership.role === "DEVELOPER"
  ) {
    actionRow.push({
      text: `✋ Claim ${t.key}`,
      callback_data: `claim:${t.key}`,
    });
  }
  if (actionRow.length > 0) rows.push(actionRow);
  rows.push(buildNavRow());

  return {
    text: lines.join("\n"),
    replyMarkup: { inline_keyboard: rows } satisfies TelegramInlineKeyboardMarkup,
  };
}

async function handleIncomingMessage(
  msg: TelegramMessagePayload,
  appBase: string
) {
  if (!msg.from || msg.from.is_bot) return;

  const telegramUserId = String(msg.from.id);
  const chatId = String(msg.chat.id);
  const rawText = (msg.text || "").trim();

  if (!checkTelegramRateLimit(telegramUserId)) {
    await sendTelegramMessage({
      chatId,
      text: "Too many requests in a short time. Please wait a few seconds and try again.",
    });
    return;
  }

  if (!rawText) {
    await sendTelegramMessage({
      chatId,
      text: "Send /help to see supported commands.",
    });
    return;
  }

  const [rawCmd, ...argParts] = rawText.split(/\s+/);
  const command = rawCmd.split("@")[0].toLowerCase();
  const arg = argParts.join(" ").trim();

  if (command === "/start") {
    if (arg) {
      const linkResult = await consumeTelegramLinkToken({
        rawToken: arg,
        telegramUserId,
        telegramChatId: chatId,
        telegramUsername: msg.from.username ?? null,
        firstName: msg.from.first_name ?? null,
        lastName: msg.from.last_name ?? null,
      });

      if (!linkResult.ok) {
        await sendTelegramMessage({
          chatId,
          text: `❌ <b>Account Linking Failed</b>\n\n${escapeTelegramHtml(linkResult.message)}`,
          replyMarkup: getUnlinkedMarkup(appBase),
        });
        return;
      }

      const displayName =
        linkResult.user.name || linkResult.user.email || "Platform User";
      await sendTelegramMessage({
        chatId,
        text: [
          `✅ <b>Telegram Account Connected!</b>`,
          ``,
          `<b>Account:</b> ${escapeTelegramHtml(displayName)}`,
          linkResult.user.email
            ? `<b>Email:</b> ${escapeTelegramHtml(linkResult.user.email)}`
            : null,
          `<b>Role:</b> ${escapeTelegramHtml(linkResult.user.globalRole)}`,
          ``,
          getHelpText(),
        ]
          .filter(Boolean)
          .join("\n"),
        replyMarkup: { inline_keyboard: [buildNavRow()] },
      });
      return;
    }

    const linked = await resolveLinkedPlatformUser(telegramUserId, chatId);
    if (!linked) {
      await sendTelegramMessage({
        chatId,
        text: getUnlinkedText(appBase),
        replyMarkup: getUnlinkedMarkup(appBase),
      });
      return;
    }

    const displayName =
      linked.user.name || linked.user.email || "Platform User";
    await sendTelegramMessage({
      chatId,
      text: [
        `👋 <b>Welcome back, ${escapeTelegramHtml(displayName)}!</b>`,
        ``,
        linked.user.email
          ? `<b>Email:</b> ${escapeTelegramHtml(linked.user.email)}`
          : null,
        `<b>Role:</b> ${escapeTelegramHtml(linked.user.globalRole)}`,
        ``,
        getHelpText(),
      ]
        .filter(Boolean)
        .join("\n"),
      replyMarkup: { inline_keyboard: [buildNavRow()] },
    });
    return;
  }

  if (command === "/help") {
    const linked = await resolveLinkedPlatformUser(telegramUserId, chatId);
    await sendTelegramMessage({
      chatId,
      text: linked
        ? getHelpText()
        : `${getHelpText()}\n\n${getUnlinkedText(appBase)}`,
      replyMarkup: linked
        ? { inline_keyboard: [buildNavRow()] }
        : getUnlinkedMarkup(appBase),
    });
    return;
  }

  // All remaining commands require a verified linked Telegram account
  const linked = await resolveLinkedPlatformUser(telegramUserId, chatId);
  if (!linked) {
    await sendTelegramMessage({
      chatId,
      text: getUnlinkedText(appBase),
      replyMarkup: getUnlinkedMarkup(appBase),
    });
    return;
  }

  if (command === "/mytasks") {
    const view = await buildMyTasksView(linked.user.id, 0);
    await sendTelegramMessage({
      chatId,
      text: view.text,
      replyMarkup: view.replyMarkup,
    });
    return;
  }

  if (command === "/available") {
    const view = await buildAvailableTasksView(linked.user.id, 0);
    await sendTelegramMessage({
      chatId,
      text: view.text,
      replyMarkup: view.replyMarkup,
    });
    return;
  }

  if (command === "/claim") {
    if (!arg) {
      await sendTelegramMessage({
        chatId,
        text: "Please specify a ticket key. Example: <code>/claim BV-12</code>",
      });
      return;
    }
    const claimOutcome = await executeTicketClaimForUser(linked.user.id, arg);
    await sendTelegramMessage({
      chatId,
      text: claimOutcome.ok
        ? claimOutcome.text
        : `❌ ${claimOutcome.message}`,
      replyMarkup: claimOutcome.ok
        ? claimOutcome.replyMarkup
        : { inline_keyboard: [buildNavRow()] },
    });
    return;
  }

  if (command === "/ticket") {
    if (!arg) {
      await sendTelegramMessage({
        chatId,
        text: "Please specify a ticket key. Example: <code>/ticket BV-12</code>",
      });
      return;
    }
    const view = await buildTicketDetailView(linked.user.id, arg, appBase);
    await sendTelegramMessage({
      chatId,
      text: view.text,
      replyMarkup: view.replyMarkup,
    });
    return;
  }

  await sendTelegramMessage({
    chatId,
    text: `Unrecognized command.\n\n${getHelpText()}`,
    replyMarkup: { inline_keyboard: [buildNavRow()] },
  });
}

async function handleCallbackQuery(
  cb: TelegramCallbackQueryPayload,
  appBase: string
) {
  if (cb.from.is_bot) return;

  const telegramUserId = String(cb.from.id);
  const chatId = cb.message ? String(cb.message.chat.id) : telegramUserId;
  const messageId = cb.message?.message_id;
  const data = (cb.data || "").trim();

  if (!checkTelegramRateLimit(telegramUserId)) {
    await answerTelegramCallbackQuery({
      callbackQueryId: cb.id,
      text: "Too many requests. Please wait a moment.",
      showAlert: true,
    });
    return;
  }

  if (data === "help") {
    await answerTelegramCallbackQuery({ callbackQueryId: cb.id });
    const linked = await resolveLinkedPlatformUser(telegramUserId, chatId);
    const text = linked
      ? getHelpText()
      : `${getHelpText()}\n\n${getUnlinkedText(appBase)}`;
    const replyMarkup = linked
      ? ({ inline_keyboard: [buildNavRow()] } satisfies TelegramInlineKeyboardMarkup)
      : getUnlinkedMarkup(appBase);

    if (messageId) {
      await editTelegramMessageText({
        chatId,
        messageId,
        text,
        replyMarkup,
      });
    } else {
      await sendTelegramMessage({ chatId, text, replyMarkup });
    }
    return;
  }

  const linked = await resolveLinkedPlatformUser(telegramUserId, chatId);
  if (!linked) {
    await answerTelegramCallbackQuery({
      callbackQueryId: cb.id,
      text: "Please link your Telegram account in Settings → Integrations first.",
      showAlert: true,
    });
    return;
  }

  const [action, param] = data.split(":");

  if (action === "mytasks") {
    const page = Number.parseInt(param ?? "0", 10);
    const view = await buildMyTasksView(
      linked.user.id,
      Number.isFinite(page) ? page : 0
    );
    await answerTelegramCallbackQuery({ callbackQueryId: cb.id });
    if (messageId) {
      await editTelegramMessageText({
        chatId,
        messageId,
        text: view.text,
        replyMarkup: view.replyMarkup,
      });
    } else {
      await sendTelegramMessage({
        chatId,
        text: view.text,
        replyMarkup: view.replyMarkup,
      });
    }
    return;
  }

  if (action === "available") {
    const page = Number.parseInt(param ?? "0", 10);
    const view = await buildAvailableTasksView(
      linked.user.id,
      Number.isFinite(page) ? page : 0
    );
    await answerTelegramCallbackQuery({ callbackQueryId: cb.id });
    if (messageId) {
      await editTelegramMessageText({
        chatId,
        messageId,
        text: view.text,
        replyMarkup: view.replyMarkup,
      });
    } else {
      await sendTelegramMessage({
        chatId,
        text: view.text,
        replyMarkup: view.replyMarkup,
      });
    }
    return;
  }

  if (action === "ticket" && param) {
    const view = await buildTicketDetailView(linked.user.id, param, appBase);
    await answerTelegramCallbackQuery({ callbackQueryId: cb.id });
    if (messageId) {
      await editTelegramMessageText({
        chatId,
        messageId,
        text: view.text,
        replyMarkup: view.replyMarkup,
      });
    } else {
      await sendTelegramMessage({
        chatId,
        text: view.text,
        replyMarkup: view.replyMarkup,
      });
    }
    return;
  }

  if (action === "claim" && param) {
    const outcome = await executeTicketClaimForUser(linked.user.id, param);
    if (!outcome.ok) {
      await answerTelegramCallbackQuery({
        callbackQueryId: cb.id,
        text: outcome.message.replace(/<[^>]+>/g, ""),
        showAlert: true,
      });
      return;
    }

    await answerTelegramCallbackQuery({
      callbackQueryId: cb.id,
      text: `Claimed ${outcome.key}!`,
    });
    if (messageId) {
      await editTelegramMessageText({
        chatId,
        messageId,
        text: outcome.text,
        replyMarkup: outcome.replyMarkup,
      });
    } else {
      await sendTelegramMessage({
        chatId,
        text: outcome.text,
        replyMarkup: outcome.replyMarkup,
      });
    }
    return;
  }

  await answerTelegramCallbackQuery({
    callbackQueryId: cb.id,
    text: "Unsupported action.",
    showAlert: true,
  });
}

export async function processTelegramWebhookUpdate(
  update: TelegramUpdatePayload,
  request?: Request
): Promise<{ ok: true; duplicate?: boolean }> {
  const fromUser = update.message?.from ?? update.callback_query?.from;
  const chatObj =
    update.message?.chat ?? update.callback_query?.message?.chat ?? null;

  const claimed = await claimTelegramWebhookUpdate({
    updateId: update.update_id,
    chatId: chatObj ? String(chatObj.id) : null,
    telegramUserId: fromUser ? String(fromUser.id) : null,
  });

  if (!claimed) {
    return { ok: true, duplicate: true };
  }

  const appBase = getAppBaseUrl(request);

  if (update.message) {
    await handleIncomingMessage(update.message, appBase);
  } else if (update.callback_query) {
    await handleCallbackQuery(update.callback_query, appBase);
  }

  return { ok: true };
}
