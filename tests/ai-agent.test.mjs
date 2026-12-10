import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  approvalActionSchema,
  chatRequestSchema,
  checkAiRateLimit,
  createConversationSchema,
  hashActionArgs,
} from "../src/ai/utils/validation.ts";
import {
  classifyGroqError,
  toolFailure,
  toolSuccess,
} from "../src/ai/utils/errors.ts";
import { buildAgentSystemPrompt } from "../src/ai/prompts/system-prompt.ts";

const ROOT = process.cwd();
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("chatRequestSchema enforces message bounds and optional UUID conversationId", () => {
  assert.equal(chatRequestSchema.safeParse({ message: "" }).success, false);
  assert.equal(
    chatRequestSchema.safeParse({ message: "a".repeat(4001) }).success,
    false
  );
  assert.equal(
    chatRequestSchema.safeParse({
      conversationId: "not-a-uuid",
      message: "Show my projects",
    }).success,
    false
  );
  const valid = chatRequestSchema.safeParse({
    conversationId: "11111111-1111-4111-8111-111111111111",
    message: "Show my active tickets",
  });
  assert.equal(valid.success, true);
});

test("createConversationSchema and approvalActionSchema validate strict UUIDs and lengths", () => {
  assert.equal(createConversationSchema.safeParse({}).success, true);
  assert.equal(
    createConversationSchema.safeParse({ title: "Sprint Planning" }).success,
    true
  );
  assert.equal(
    approvalActionSchema.safeParse({ approvalId: "bad-id" }).success,
    false
  );
  assert.equal(
    approvalActionSchema.safeParse({
      approvalId: "22222222-2222-4222-8222-222222222222",
      conversationId: "11111111-1111-4111-8111-111111111111",
    }).success,
    true
  );
});

test("hashActionArgs produces deterministic canonical hashes and detects argument or tool tampering", () => {
  const h1 = hashActionArgs("claim_ticket", {
    ticketId: "t1",
    projectId: "p1",
  });
  const h2 = hashActionArgs("claim_ticket", {
    projectId: "p1",
    ticketId: "t1",
  });
  assert.equal(h1, h2);

  const tamperedArgs = hashActionArgs("claim_ticket", {
    projectId: "p2",
    ticketId: "t1",
  });
  const tamperedTool = hashActionArgs("release_ticket", {
    projectId: "p1",
    ticketId: "t1",
  });
  assert.notEqual(h1, tamperedArgs);
  assert.notEqual(h1, tamperedTool);
});

test("checkAiRateLimit enforces bounded sliding window per user", () => {
  const testUser = `rate-test-${Date.now()}`;
  let lastResult = { allowed: true, retryAfterSeconds: 0 };
  for (let i = 0; i < 31; i += 1) {
    lastResult = checkAiRateLimit(testUser);
  }
  assert.equal(lastResult.allowed, false);
  assert.ok(lastResult.retryAfterSeconds >= 1);
});

test("classifyGroqError handles rate limits, auth failures, and transient errors cleanly", () => {
  const rateLimit = classifyGroqError(
    new Error("429 Too Many Requests: rate_limit reached")
  );
  assert.equal(rateLimit.status, 429);
  assert.match(rateLimit.message, /rate limit/i);

  const authFail = classifyGroqError(new Error("401 Invalid API key"));
  assert.equal(authFail.status, 503);

  const other = classifyGroqError(new Error("Socket timeout"));
  assert.equal(other.status, 503);

  const ok = toolSuccess("Done", { count: 1 }, "projects");
  assert.equal(ok.success, true);
  const fail = toolFailure("Forbidden", "FORBIDDEN");
  assert.equal(fail.success, false);
  assert.equal(fail.errorCode, "FORBIDDEN");
});

test("system prompt encodes current role architecture without STUDENT role and defends against prompt injection", () => {
  const prompt = buildAgentSystemPrompt({
    userId: "u-123",
    userName: "Ameer",
    userEmail: "ameer@example.com",
    globalRole: "USER",
    conversationId: "c-456",
  });

  assert.match(prompt, /DEVELOPER, TEAM_LEAD, TEACHER/);
  assert.doesNotMatch(prompt, /STUDENT/);
  assert.match(prompt, /untrusted (user input|data)/i);
  assert.match(prompt, /Ameer/);
});

test("tool registry exposes all required domain tools with strict read/mutation approval split", () => {
  const indexSrc = readSrc("src/ai/tools/index.ts");
  for (const mod of [
    "buildProjectTools",
    "buildTicketTools",
    "buildMemberTools",
    "buildWorkloadTools",
    "buildCommentTools",
    "buildNotificationTools",
    "buildGitHubTools",
  ]) {
    assert.ok(indexSrc.includes(mod), `Missing ${mod} in tools/index.ts`);
  }

  const expectedReadTools = [
    ["src/ai/tools/project.tools.ts", "get_my_projects"],
    ["src/ai/tools/project.tools.ts", "get_project_details"],
    ["src/ai/tools/project.tools.ts", "get_project_features"],
    ["src/ai/tools/project.tools.ts", "get_project_activity"],
    ["src/ai/tools/project.tools.ts", "get_project_statistics"],
    ["src/ai/tools/ticket.tools.ts", "get_my_tickets"],
    ["src/ai/tools/ticket.tools.ts", "get_available_tickets"],
    ["src/ai/tools/ticket.tools.ts", "get_project_tickets"],
    ["src/ai/tools/ticket.tools.ts", "get_ticket_details"],
    ["src/ai/tools/ticket.tools.ts", "get_ticket_labels"],
    ["src/ai/tools/member.tools.ts", "get_project_members"],
    ["src/ai/tools/member.tools.ts", "get_my_team"],
    ["src/ai/tools/member.tools.ts", "get_team_lead"],
    ["src/ai/tools/member.tools.ts", "get_member_details"],
    ["src/ai/tools/member.tools.ts", "get_member_active_tickets"],
    ["src/ai/tools/workload.tools.ts", "get_developer_workload"],
    ["src/ai/tools/workload.tools.ts", "get_project_workload"],
    ["src/ai/tools/comment.tools.ts", "get_ticket_comments"],
    ["src/ai/tools/comment.tools.ts", "get_ticket_activity"],
    ["src/ai/tools/notification.tools.ts", "get_my_notifications"],
    ["src/ai/tools/notification.tools.ts", "get_unread_notifications"],
    ["src/ai/tools/github.tools.ts", "get_project_repository"],
    ["src/ai/tools/github.tools.ts", "get_ticket_branch"],
    ["src/ai/tools/github.tools.ts", "get_ticket_pull_requests"],
    ["src/ai/tools/github.tools.ts", "get_pull_request_details"],
    ["src/ai/tools/github.tools.ts", "get_ticket_commits"],
    ["src/ai/tools/github.tools.ts", "get_github_connection_status"],
  ];
  for (const [file, name] of expectedReadTools) {
    assert.ok(readSrc(file).includes(name), `Missing tool ${name} in ${file}`);
  }

  const ticketSrc = readSrc("src/ai/tools/ticket.tools.ts");
  for (const mutating of [
    "create_ticket",
    "claim_ticket",
    "release_ticket",
    "update_ticket_status",
    "reassign_ticket",
    "auto_assign_ticket",
  ]) {
    assert.ok(ticketSrc.includes(mutating), `Missing ${mutating}`);
  }
  assert.ok(
    readSrc("src/ai/tools/comment.tools.ts").includes("add_ticket_comment")
  );
  assert.ok(
    readSrc("src/ai/tools/notification.tools.ts").includes(
      "mark_notification_read"
    )
  );
  assert.ok(
    readSrc("src/ai/tools/notification.tools.ts").includes(
      "mark_all_notifications_read"
    )
  );
});

test("security & concurrency safeguards exist across auth context, approval service, checkpointer, graph, and routes", () => {
  const authCtxSrc = readSrc("src/ai/middleware/auth-context.ts");
  assert.ok(authCtxSrc.includes('cookies.get("token")'));
  assert.ok(authCtxSrc.includes("userId: params.user.id"));

  const approvalSrc = readSrc("src/ai/services/approval.service.ts");
  assert.ok(approvalSrc.includes('status: "PENDING"'));
  assert.ok(approvalSrc.includes("hashActionArgs"));
  assert.ok(approvalSrc.includes("reg.describeApproval"));
  assert.ok(approvalSrc.includes("aiApprovalRequest.updateMany"));
  assert.ok(approvalSrc.includes("expiresAt: { gt: now }"));

  const convoSrc = readSrc("src/ai/services/conversation.service.ts");
  assert.ok(convoSrc.includes("where: { id: conversationId, userId }"));
  assert.ok(convoSrc.includes("aiCheckpointer.deleteThread(conversationId)"));

  const graphSrc = readSrc("src/ai/graph.ts");
  assert.ok(graphSrc.includes("AI_CONFIG.maxToolIterations"));
  assert.ok(graphSrc.includes("interrupt<"));
  assert.ok(graphSrc.includes("PrismaCheckpointSaver") || graphSrc.includes("aiCheckpointer"));

  for (const routeFile of [
    "src/app/api/ai/chat/route.ts",
    "src/app/api/ai/conversations/route.ts",
    "src/app/api/ai/conversations/[conversationId]/route.ts",
    "src/app/api/ai/approve/route.ts",
    "src/app/api/ai/cancel/route.ts",
  ]) {
    const content = readSrc(routeFile);
    assert.ok(
      content.includes("withAuth") || content.includes("authenticateAgentUser"),
      `Route ${routeFile} must enforce authentication`
    );
  }

  // Ensure Groq key is never leaked via NEXT_PUBLIC_
  const configSrc = readSrc("src/ai/config.ts");
  assert.doesNotMatch(configSrc, /NEXT_PUBLIC_GROQ_API_KEY/);
});

test("frontend AI assistant components and AppShell/layout mount exist", () => {
  const layoutSrc = readSrc("src/app/(app)/layout.tsx");
  assert.ok(layoutSrc.includes("AssistantProvider"));
  assert.ok(layoutSrc.includes("AssistantTrigger"));
  assert.ok(layoutSrc.includes("AssistantPanel"));

  for (const uiFile of [
    "src/lib/api/ai.api.ts",
    "src/components/ai-assistant/assistant-provider.tsx",
    "src/components/ai-assistant/assistant-panel.tsx",
    "src/components/ai-assistant/assistant-trigger.tsx",
    "src/components/ai-assistant/chat-window.tsx",
    "src/components/ai-assistant/chat-input.tsx",
    "src/components/ai-assistant/chat-message.tsx",
    "src/components/ai-assistant/conversation-sidebar.tsx",
    "src/components/ai-assistant/tool-status.tsx",
    "src/components/ai-assistant/action-confirmation.tsx",
    "src/components/ai-assistant/ticket-result-card.tsx",
    "src/components/ai-assistant/project-result-card.tsx",
    "src/components/ai-assistant/workload-card.tsx",
    "src/components/ai-assistant/github-result-card.tsx",
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, uiFile)), `Missing ${uiFile}`);
  }
});
