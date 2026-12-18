import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { AI_CONFIG } from "../config";
import { aiCheckpointer } from "./checkpointer.service";

export async function createConversation(userId: string, title?: string) {
  const cleanTitle = title?.trim() || "New Conversation";
  return prisma.aiConversation.create({
    data: {
      userId,
      title: cleanTitle.slice(0, 120),
    },
  });
}

export async function listUserConversations(userId: string, limit = 30) {
  return prisma.aiConversation.findMany({
    where: { userId },
    orderBy: [{ updatedAt: "desc" }],
    take: Math.min(Math.max(limit, 1), 100),
    include: {
      messages: {
        orderBy: [{ createdAt: "desc" }],
        take: 1,
        select: {
          content: true,
          role: true,
          createdAt: true,
        },
      },
      _count: {
        select: {
          messages: true,
        },
      },
    },
  });
}

export async function getUserConversation(
  conversationId: string,
  userId: string
) {
  const conversation = await prisma.aiConversation.findFirst({
    where: { id: conversationId, userId },
    include: {
      messages: {
        orderBy: [{ createdAt: "asc" }],
        take: 100,
      },
      approvals: {
        where: { userId },
        orderBy: [{ createdAt: "desc" }],
        take: 25,
      },
    },
  });

  if (!conversation) return null;

  // Automatically mark stale pending approvals as EXPIRED when reading
  const now = new Date();
  const expiredIds = conversation.approvals
    .filter((a) => a.status === "PENDING" && a.expiresAt <= now)
    .map((a) => a.id);

  if (expiredIds.length > 0) {
    await prisma.aiApprovalRequest.updateMany({
      where: { id: { in: expiredIds }, status: "PENDING" },
      data: { status: "EXPIRED", resolvedAt: now },
    });
    for (const a of conversation.approvals) {
      if (expiredIds.includes(a.id)) {
        a.status = "EXPIRED";
        a.resolvedAt = now;
      }
    }
  }

  return conversation;
}

export async function updateConversationTitleFromPrompt(
  conversationId: string,
  userId: string,
  prompt: string
) {
  const convo = await prisma.aiConversation.findFirst({
    where: { id: conversationId, userId },
    select: { id: true, title: true },
  });
  if (!convo) return;

  if (convo.title === "New Conversation") {
    const clean = prompt.trim().replace(/\s+/g, " ");
    const truncated = clean.length > 56 ? `${clean.slice(0, 53)}...` : clean;
    if (truncated) {
      await prisma.aiConversation.update({
        where: { id: conversationId },
        data: { title: truncated },
      });
    }
  } else {
    await prisma.aiConversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    });
  }
}

export async function deleteUserConversation(
  conversationId: string,
  userId: string
): Promise<boolean> {
  const deleted = await prisma.aiConversation.deleteMany({
    where: { id: conversationId, userId },
  });
  if (deleted.count === 0) return false;

  // Also wipe LangGraph checkpoints stored under threadId === conversationId
  await aiCheckpointer.deleteThread(conversationId);
  return true;
}

export async function appendConversationMessage(params: {
  conversationId: string;
  role: "USER" | "ASSISTANT" | "TOOL" | "SYSTEM";
  content: string;
  toolCallsJson?: unknown;
  structuredData?: unknown;
}) {
  return prisma.aiMessage.create({
    data: {
      conversationId: params.conversationId,
      role: params.role,
      content: params.content,
      toolCallsJson:
        params.toolCallsJson !== undefined
          ? (params.toolCallsJson as Prisma.InputJsonValue)
          : Prisma.JsonNull,
      structuredData:
        params.structuredData !== undefined
          ? (params.structuredData as Prisma.InputJsonValue)
          : Prisma.JsonNull,
    },
  });
}

export function trimMessagesForContext<T>(
  messages: T[],
  maxMessages = AI_CONFIG.historyWindowMessages
): T[] {
  if (messages.length <= maxMessages) return messages;
  return messages.slice(messages.length - maxMessages);
}
