import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { NextRequest } from "next/server";

import { prisma } from "../src/lib/prisma";
import {
  verifyTelegramWebhookSecret,
  getTelegramConfigStatus,
} from "../src/lib/telegram/config";
import { processTelegramWebhookUpdate } from "../src/lib/telegram/bot";
import {
  createTelegramLinkingSession,
  consumeTelegramLinkToken,
  disconnectTelegramAccount,
  getTelegramConnectionStatus,
  hashTelegramLinkToken,
  sendTelegramTicketNotifications,
  updateTelegramNotificationPreference,
} from "../src/services/telegram.service";
import { claimTicket, createTicket, updateTicket } from "../src/services/ticket.service";
import { POST as webhookPost } from "../src/app/api/integrations/telegram/webhook/route";

// Configure isolated test environment settings cleanly
process.env.TELEGRAM_BOT_TOKEN = "123456789:TEST_TELEGRAM_BOT_TOKEN_SECRET_VALUE";
process.env.TELEGRAM_BOT_USERNAME = "tickets_test_bot";
process.env.TELEGRAM_WEBHOOK_SECRET = "test-webhook-secret-token-value";
process.env.APP_BASE_URL = "https://tickets.example.com";

const originalFetch = globalThis.fetch;
const telegramApiCalls = [];
let simulatedTelegramFailure = null;

function resetCapturedTelegramCalls() {
  telegramApiCalls.length = 0;
  simulatedTelegramFailure = null;
}

globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input.toString();
  if (url.startsWith("https://api.telegram.org/bot")) {
    const method = url.split("/").pop() || "unknown";
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    telegramApiCalls.push({ method, body });

    if (simulatedTelegramFailure) {
      return new Response(
        JSON.stringify({
          ok: false,
          error_code: simulatedTelegramFailure.status,
          description: simulatedTelegramFailure.description,
        }),
        {
          status: simulatedTelegramFailure.status,
          headers: { "Content-Type": "application/json" },
        }
      );
    }

    return new Response(
      JSON.stringify({ ok: true, result: { message_id: 1001 } }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }
    );
  }
  return originalFetch(input, init);
};

test("Telegram Bot Integration MVP — End-to-End Suite (14 scenarios)", async (t) => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const leadTgId = String(900000000 + Math.floor(Math.random() * 1000000));
  const devTgId = String(910000000 + Math.floor(Math.random() * 1000000));
  const unlinkedTgId = String(920000000 + Math.floor(Math.random() * 1000000));
  const outsiderTgId = String(930000000 + Math.floor(Math.random() * 1000000));

  let updateCounter = 800000 + Math.floor(Math.random() * 10000);
  const nextUpdateId = () => ++updateCounter;
  const trackedUpdateIds = [];

  // Create isolated test users and project
  const leadUser = await prisma.user.create({
    data: {
      name: `Lead Tester ${suffix}`,
      email: `tg-lead-${suffix}@example.com`,
      globalRole: "USER",
    },
  });

  const devUser = await prisma.user.create({
    data: {
      name: `Dev Tester ${suffix}`,
      email: `tg-dev-${suffix}@example.com`,
      globalRole: "USER",
    },
  });

  const outsiderUser = await prisma.user.create({
    data: {
      name: `Outsider Tester ${suffix}`,
      email: `tg-outsider-${suffix}@example.com`,
      globalRole: "USER",
    },
  });

  const projectKey = `T${suffix.slice(0, 4).toUpperCase()}`;
  const project = await prisma.project.create({
    data: {
      name: `Telegram Test Project ${suffix}`,
      projectKey,
      createdById: leadUser.id,
      githubSyncEnabled: false,
      members: {
        create: [
          { userId: leadUser.id, role: "TEAM_LEAD" },
          { userId: devUser.id, role: "DEVELOPER" },
        ],
      },
    },
  });

  const privateProjectKey = `P${suffix.slice(0, 4).toUpperCase()}`;
  const privateProject = await prisma.project.create({
    data: {
      name: `Private Outsider Project ${suffix}`,
      projectKey: privateProjectKey,
      createdById: outsiderUser.id,
      githubSyncEnabled: false,
      members: {
        create: [{ userId: outsiderUser.id, role: "TEAM_LEAD" }],
      },
    },
  });

  t.after(async () => {
    globalThis.fetch = originalFetch;
    await prisma.telegramProcessedUpdate
      .deleteMany({
        where: { updateId: { in: trackedUpdateIds.map(String) } },
      })
      .catch(() => {});
    await prisma.notification
      .deleteMany({
        where: {
          userId: { in: [leadUser.id, devUser.id, outsiderUser.id] },
        },
      })
      .catch(() => {});
    await prisma.project
      .deleteMany({
        where: { id: { in: [project.id, privateProject.id] } },
      })
      .catch(() => {});
    await prisma.user
      .deleteMany({
        where: { id: { in: [leadUser.id, devUser.id, outsiderUser.id] } },
      })
      .catch(() => {});
  });

  await t.test("0. Config status never exposes secrets", () => {
    const cfg = getTelegramConfigStatus();
    assert.equal(cfg.configured, true);
    assert.equal(cfg.botUsername, "tickets_test_bot");
    assert.equal(cfg.hasBotToken, true);
    assert.equal(cfg.hasWebhookSecret, true);
    assert.equal(JSON.stringify(cfg).includes("TEST_TELEGRAM_BOT_TOKEN_SECRET_VALUE"), false);
  });

  await t.test("6. Invalid webhook secret is rejected", async () => {
    assert.equal(verifyTelegramWebhookSecret(null), false);
    assert.equal(verifyTelegramWebhookSecret("wrong-secret"), false);
    assert.equal(verifyTelegramWebhookSecret(process.env.TELEGRAM_WEBHOOK_SECRET), true);

    const req = new NextRequest("http://localhost:3000/api/integrations/telegram/webhook", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-telegram-bot-api-secret-token": "wrong-secret",
      },
      body: JSON.stringify({ update_id: nextUpdateId() }),
    });
    const res = await webhookPost(req);
    assert.equal(res.status, 401);
  });

  await t.test("5. Unlinked user sending commands receives linking instructions", async () => {
    resetCapturedTelegramCalls();
    const uid = nextUpdateId();
    trackedUpdateIds.push(uid);

    const req = new NextRequest("http://localhost:3000/api/integrations/telegram/webhook", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-telegram-bot-api-secret-token": process.env.TELEGRAM_WEBHOOK_SECRET,
      },
      body: JSON.stringify({
        update_id: uid,
        message: {
          message_id: 1,
          from: { id: Number(unlinkedTgId), first_name: "Unlinked" },
          chat: { id: Number(unlinkedTgId), type: "private" },
          text: "/mytasks",
        },
      }),
    });

    const res = await webhookPost(req);
    assert.equal(res.status, 200);
    assert.equal(telegramApiCalls.length, 1);
    assert.match(telegramApiCalls[0].body.text, /not linked/i);
  });

  await t.test("2 & 3. Invalid and expired linking tokens are rejected", async () => {
    const invalidRes = await consumeTelegramLinkToken({
      rawToken: "nonexistent_token_1234567890",
      telegramUserId: devTgId,
      telegramChatId: devTgId,
    });
    assert.equal(invalidRes.ok, false);
    assert.equal(invalidRes.reason, "invalid_token");

    const rawExpired = "expired_token_value_1234567890";
    await prisma.telegramLinkToken.create({
      data: {
        tokenHash: hashTelegramLinkToken(rawExpired),
        userId: devUser.id,
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    const expiredRes = await consumeTelegramLinkToken({
      rawToken: rawExpired,
      telegramUserId: devTgId,
      telegramChatId: devTgId,
    });
    assert.equal(expiredRes.ok, false);
    assert.equal(expiredRes.reason, "expired_token");
  });

  await t.test("1 & 4. Successful Telegram linking, single-use invalidation, and duplicate linking prevention", async () => {
    resetCapturedTelegramCalls();
    const session = await createTelegramLinkingSession(devUser.id);
    assert.equal(session.ok, true);
    assert.match(session.deepLink, /^https:\/\/t\.me\/tickets_test_bot\?start=/);

    const token = new URL(session.deepLink).searchParams.get("start");
    assert.ok(token);

    // Ensure token hash (not plaintext) is stored in DB
    const storedToken = await prisma.telegramLinkToken.findUnique({
      where: { tokenHash: hashTelegramLinkToken(token) },
    });
    assert.ok(storedToken);
    assert.equal(storedToken.tokenHash === token, false);

    // User executes /start <token> via webhook
    const uid = nextUpdateId();
    trackedUpdateIds.push(uid);
    await processTelegramWebhookUpdate({
      update_id: uid,
      message: {
        message_id: 2,
        from: {
          id: Number(devTgId),
          first_name: "Dev",
          last_name: "User",
          username: "dev_tester",
        },
        chat: { id: Number(devTgId), type: "private" },
        text: `/start ${token}`,
      },
    });

    assert.equal(telegramApiCalls.length, 1);
    assert.match(telegramApiCalls[0].body.text, /Telegram Account Connected/i);

    const status = await getTelegramConnectionStatus(devUser.id);
    assert.equal(status.connected, true);
    assert.equal(status.connection?.telegramUserId, devTgId);

    // Reuse of single-use token must fail
    const replayRes = await consumeTelegramLinkToken({
      rawToken: token,
      telegramUserId: devTgId,
      telegramChatId: devTgId,
    });
    assert.equal(replayRes.ok, false);
    assert.equal(replayRes.reason, "already_used");

    // Duplicate linking: same user trying to generate another link must fail (409)
    const dupUserLink = await createTelegramLinkingSession(devUser.id);
    assert.equal(dupUserLink.ok, false);
    assert.equal(dupUserLink.status, 409);

    // Duplicate linking: another platform user trying to link already-used Telegram ID must fail
    const leadSession = await createTelegramLinkingSession(leadUser.id);
    assert.equal(leadSession.ok, true);
    const leadToken = new URL(leadSession.deepLink).searchParams.get("start");
    const collisionRes = await consumeTelegramLinkToken({
      rawToken: leadToken,
      telegramUserId: devTgId,
      telegramChatId: devTgId,
    });
    assert.equal(collisionRes.ok, false);
    assert.equal(collisionRes.reason, "telegram_already_linked");

    // Now link leadUser to their own Telegram ID and outsiderUser to theirs
    const leadConsume = await consumeTelegramLinkToken({
      rawToken: leadToken,
      telegramUserId: leadTgId,
      telegramChatId: leadTgId,
      first_name: "Lead",
    });
    assert.equal(leadConsume.ok, true);

    const outSession = await createTelegramLinkingSession(outsiderUser.id);
    assert.equal(outSession.ok, true);
    const outConsume = await consumeTelegramLinkToken({
      rawToken: new URL(outSession.deepLink).searchParams.get("start"),
      telegramUserId: outsiderTgId,
      telegramChatId: outsiderTgId,
      first_name: "Outsider",
    });
    assert.equal(outConsume.ok, true);
  });

  await t.test("7. Duplicate Telegram update is ignored atomically", async () => {
    resetCapturedTelegramCalls();
    const dupId = nextUpdateId();
    trackedUpdateIds.push(dupId);

    const payload = {
      update_id: dupId,
      message: {
        message_id: 3,
        from: { id: Number(devTgId), first_name: "Dev" },
        chat: { id: Number(devTgId), type: "private" },
        text: "/help",
      },
    };

    const first = await processTelegramWebhookUpdate(payload);
    const second = await processTelegramWebhookUpdate(payload);

    assert.equal(first.duplicate, undefined);
    assert.equal(second.duplicate, true);
    assert.equal(telegramApiCalls.length, 1);
  });

  // Seed 11 assigned tickets in bulk for /mytasks pagination test
  await prisma.ticket.createMany({
    data: Array.from({ length: 11 }, (_, idx) => {
      const n = idx + 1;
      return {
        key: `${projectKey}-${n}`,
        ticketNumber: n,
        title: `Assigned Task ${n}`,
        description: `Detailed spec for task ${n}`,
        priority: n === 1 ? "URGENT" : "MEDIUM",
        projectId: project.id,
        createdById: leadUser.id,
        assigneeId: devUser.id,
        githubBranchEnabled: false,
      };
    }),
  });
  await prisma.project.update({
    where: { id: project.id },
    data: { ticketCounter: 11 },
  });

  const availableTicketRes = await createTicket(project.id, leadUser.id, {
    title: "Implement Telegram Auth",
    description: "Build Telegram linking and notifications",
    priority: "HIGH",
    githubBranchEnabled: false,
  });
  const availableTicket = availableTicketRes.ticket;
  assert.ok(availableTicket);

  const doneUnassignedRes = await createTicket(project.id, leadUser.id, {
    title: "Completed Legacy Item",
    priority: "LOW",
    githubBranchEnabled: false,
  });
  await updateTicket(project.id, doneUnassignedRes.ticket.id, leadUser.id, {
    status: "DONE",
  });

  const privateTicketRes = await createTicket(privateProject.id, outsiderUser.id, {
    title: "Secret Project Ticket",
    priority: "HIGH",
    githubBranchEnabled: false,
  });
  const privateTicket = privateTicketRes.ticket;

  await t.test("8. Successful /mytasks with pagination (>10 tickets)", async () => {
    resetCapturedTelegramCalls();
    const uid1 = nextUpdateId();
    const uid2 = nextUpdateId();
    trackedUpdateIds.push(uid1, uid2);

    await processTelegramWebhookUpdate({
      update_id: uid1,
      message: {
        message_id: 10,
        from: { id: Number(devTgId), first_name: "Dev" },
        chat: { id: Number(devTgId), type: "private" },
        text: "/mytasks",
      },
    });

    assert.equal(telegramApiCalls.length, 1);
    const page1Msg = telegramApiCalls[0].body;
    assert.match(page1Msg.text, /My Tasks \(11\)/);
    assert.match(page1Msg.text, /Page 1\/2/);
    const flatButtons = page1Msg.reply_markup.inline_keyboard.flat();
    assert.ok(flatButtons.some((b) => b.callback_data === "mytasks:1"));

    // Click Next page inline button
    await processTelegramWebhookUpdate({
      update_id: uid2,
      callback_query: {
        id: "cb_mytasks_p2",
        from: { id: Number(devTgId), first_name: "Dev" },
        message: {
          message_id: 10,
          chat: { id: Number(devTgId), type: "private" },
        },
        data: "mytasks:1",
      },
    });

    const editCall = telegramApiCalls.find((c) => c.method === "editMessageText");
    assert.ok(editCall);
    assert.match(editCall.body.text, /Page 2\/2/);
  });

  await t.test("9. Successful /available shows open unassigned tickets with Claim buttons (and blocks TEAM_LEAD)", async () => {
    resetCapturedTelegramCalls();
    const uidDev = nextUpdateId();
    const uidLead = nextUpdateId();
    trackedUpdateIds.push(uidDev, uidLead);

    await processTelegramWebhookUpdate({
      update_id: uidDev,
      message: {
        message_id: 11,
        from: { id: Number(devTgId), first_name: "Dev" },
        chat: { id: Number(devTgId), type: "private" },
        text: "/available",
      },
    });

    assert.equal(telegramApiCalls.length, 1);
    const msg = telegramApiCalls[0].body;
    assert.match(msg.text, new RegExp(availableTicket.key));
    assert.equal(msg.text.includes(doneUnassignedRes.ticket.key), false);
    const buttons = msg.reply_markup.inline_keyboard.flat();
    assert.ok(buttons.some((b) => b.callback_data === `claim:${availableTicket.key}`));

    // TEAM_LEAD cannot claim via /available
    await processTelegramWebhookUpdate({
      update_id: uidLead,
      message: {
        message_id: 12,
        from: { id: Number(leadTgId), first_name: "Lead" },
        chat: { id: Number(leadTgId), type: "private" },
        text: "/available",
      },
    });
    assert.match(telegramApiCalls[1].body.text, /DEVELOPER/);
  });

  await t.test("10 & 11. Successful /claim for DEVELOPER and unauthorized claim checks", async () => {
    resetCapturedTelegramCalls();
    const uidUnauthLead = nextUpdateId();
    const uidOutsider = nextUpdateId();
    const uidClaimSuccess = nextUpdateId();
    const uidAlreadyClaimed = nextUpdateId();
    trackedUpdateIds.push(uidUnauthLead, uidOutsider, uidClaimSuccess, uidAlreadyClaimed);

    // Team Lead cannot claim
    await processTelegramWebhookUpdate({
      update_id: uidUnauthLead,
      message: {
        message_id: 20,
        from: { id: Number(leadTgId), first_name: "Lead" },
        chat: { id: Number(leadTgId), type: "private" },
        text: `/claim ${availableTicket.key}`,
      },
    });
    assert.match(telegramApiCalls[0].body.text, /DEVELOPER/);

    // Developer cannot claim ticket from another private project
    await processTelegramWebhookUpdate({
      update_id: uidOutsider,
      message: {
        message_id: 21,
        from: { id: Number(devTgId), first_name: "Dev" },
        chat: { id: Number(devTgId), type: "private" },
        text: `/claim ${privateTicket.key}`,
      },
    });
    assert.match(telegramApiCalls[1].body.text, /not found|access/i);

    // Developer claims eligible ticket cleanly & notifies creator (leadUser)
    telegramApiCalls.length = 0;
    await processTelegramWebhookUpdate({
      update_id: uidClaimSuccess,
      message: {
        message_id: 22,
        from: { id: Number(devTgId), first_name: "Dev" },
        chat: { id: Number(devTgId), type: "private" },
        text: `/claim ${availableTicket.key}`,
      },
    });

    // Wait briefly for fire-and-forget notification dispatch
    await new Promise((r) => setTimeout(r, 150));

    const devReply = telegramApiCalls.find(
      (c) =>
        c.method === "sendMessage" &&
        String(c.body.chat_id) === devTgId
    );
    assert.ok(devReply);
    assert.match(devReply.body.text, new RegExp(`Successfully claimed ${availableTicket.key}`));

    const creatorNotif = telegramApiCalls.find(
      (c) =>
        c.method === "sendMessage" &&
        String(c.body.chat_id) === leadTgId
    );
    assert.ok(creatorNotif);
    assert.match(creatorNotif.body.text, new RegExp(availableTicket.key));

    // Verify DB state updated
    const updatedRow = await prisma.ticket.findUnique({
      where: { id: availableTicket.id },
    });
    assert.equal(updatedRow?.assigneeId, devUser.id);

    // Second claim attempt returns already-assigned error
    await processTelegramWebhookUpdate({
      update_id: uidAlreadyClaimed,
      message: {
        message_id: 23,
        from: { id: Number(devTgId), first_name: "Dev" },
        chat: { id: Number(devTgId), type: "private" },
        text: `/claim ${availableTicket.key}`,
      },
    });
    const lastCall = telegramApiCalls[telegramApiCalls.length - 1];
    assert.match(lastCall.body.text, /already been assigned/i);
  });

  await t.test("12. Successful /ticket details and unauthorized project protection", async () => {
    resetCapturedTelegramCalls();
    const uidOk = nextUpdateId();
    const uidDenied = nextUpdateId();
    trackedUpdateIds.push(uidOk, uidDenied);

    await processTelegramWebhookUpdate({
      update_id: uidOk,
      message: {
        message_id: 30,
        from: { id: Number(devTgId), first_name: "Dev" },
        chat: { id: Number(devTgId), type: "private" },
        text: `/ticket ${availableTicket.key}`,
      },
    });

    assert.equal(telegramApiCalls.length, 1);
    const body = telegramApiCalls[0].body;
    assert.match(body.text, new RegExp(availableTicket.key));
    assert.match(body.text, /Implement Telegram Auth/);
    assert.ok(
      body.reply_markup.inline_keyboard
        .flat()
        .some((b) => b.url?.includes(`/projects/${project.id}/tickets/${availableTicket.id}`))
    );

    // Cross-project access denied
    await processTelegramWebhookUpdate({
      update_id: uidDenied,
      message: {
        message_id: 31,
        from: { id: Number(devTgId), first_name: "Dev" },
        chat: { id: Number(devTgId), type: "private" },
        text: `/ticket ${privateTicket.key}`,
      },
    });
    assert.match(telegramApiCalls[1].body.text, /not found|access/i);
  });

  await t.test("13 & 14. Notification preference respect + graceful delivery failure handling", async () => {
    resetCapturedTelegramCalls();

    // Web assignment triggers Telegram notification when notificationsEnabled=true
    const newTicketRes = await createTicket(project.id, leadUser.id, {
      title: "Notify Web Assign",
      assigneeId: devUser.id,
      githubBranchEnabled: false,
    });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(
      telegramApiCalls.some((c) => String(c.body.chat_id) === devTgId),
      true
    );

    // Disable preference -> no Telegram message sent
    await updateTelegramNotificationPreference(devUser.id, false);
    resetCapturedTelegramCalls();
    await updateTicket(project.id, newTicketRes.ticket.id, leadUser.id, {
      assigneeId: null,
    });
    await updateTicket(project.id, newTicketRes.ticket.id, leadUser.id, {
      assigneeId: devUser.id,
    });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(telegramApiCalls.length, 0);

    // Re-enable preference, simulate 403 blocked bot -> ticket claim MUST succeed & not roll back
    await updateTelegramNotificationPreference(devUser.id, true);
    resetCapturedTelegramCalls();
    simulatedTelegramFailure = {
      status: 403,
      description: "Forbidden: bot was blocked by the user",
    };

    const failTicketRes = await createTicket(project.id, leadUser.id, {
      title: "Survive Bot Block",
      githubBranchEnabled: false,
    });
    const claimSurvives = await claimTicket(
      project.id,
      failTicketRes.ticket.id,
      devUser.id
    );
    assert.equal(claimSurvives.success, true);

    const directRes = await sendTelegramTicketNotifications([
      {
        userId: devUser.id,
        type: "TICKET_ASSIGNED",
        title: "Test blocked failure",
        message: "Should not throw",
        link: `/projects/${project.id}/tickets/${failTicketRes.ticket.id}`,
      },
    ]);
    assert.equal(directRes.attempted, 1);
    assert.equal(directRes.failed, 1);

    const connAfterErr = await getTelegramConnectionStatus(devUser.id);
    assert.match(connAfterErr.connection?.lastError || "", /blocked/i);

    // Clean disconnect
    await disconnectTelegramAccount(devUser.id);
    const afterDisc = await getTelegramConnectionStatus(devUser.id);
    assert.equal(afterDisc.connected, false);
  });
});
