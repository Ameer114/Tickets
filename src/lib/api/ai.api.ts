import { ApiError, apiFetch } from "@/lib/api-client";

export type AiConversationSummary = {
  id: string;
  userId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages?: Array<{
    content: string;
    role: string;
    createdAt: string;
  }>;
  _count?: {
    messages: number;
  };
};

export type AiToolCard = {
  toolName: string;
  cardType: string;
  message: string;
  data: Record<string, unknown>;
};

export type AiApprovalRecord = {
  id?: string;
  approvalId?: string;
  conversationId: string;
  toolName: string;
  actionLabel: string;
  targetSummary: string;
  status: "PENDING" | "EXECUTED" | "CANCELLED" | "EXPIRED" | "FAILED" | string;
  expiresAt: string;
  errorMessage?: string | null;
};

export type AiMessageRecord = {
  id: string;
  conversationId: string;
  role: "USER" | "ASSISTANT" | "TOOL" | "SYSTEM";
  content: string;
  structuredData?: {
    cards?: AiToolCard[];
    pendingApproval?: AiApprovalRecord;
  } | null;
  createdAt: string;
};

export type AiConversationDetail = AiConversationSummary & {
  messages: AiMessageRecord[];
  approvals: Array<
    AiApprovalRecord & {
      id: string;
      resolvedAt?: string | null;
    }
  >;
};

export type AiStreamEvent =
  | { type: "meta"; conversationId: string }
  | { type: "status"; text: string }
  | { type: "tool_status"; toolName: string; status: "running" | "done" }
  | { type: "token"; text: string }
  | { type: "cards"; cards: AiToolCard[] }
  | { type: "approval"; approval: AiApprovalRecord }
  | {
      type: "done";
      messageId: string;
      content: string;
      cards: AiToolCard[];
    }
  | { type: "error"; message: string; code?: string };

export const listAiConversations = () =>
  apiFetch<{ conversations: AiConversationSummary[] }>("/api/ai/conversations");

export const createAiConversation = (title?: string) =>
  apiFetch<{ conversation: AiConversationSummary }>("/api/ai/conversations", {
    method: "POST",
    body: JSON.stringify(title ? { title } : {}),
  });

export const getAiConversation = (conversationId: string) =>
  apiFetch<{ conversation: AiConversationDetail }>(
    `/api/ai/conversations/${conversationId}`
  );

export const deleteAiConversation = (conversationId: string) =>
  apiFetch<{ success: boolean }>(`/api/ai/conversations/${conversationId}`, {
    method: "DELETE",
  });

export const approveAiAction = (approvalId: string, conversationId?: string) =>
  apiFetch<{
    ok: boolean;
    message: string;
    assistantMessage?: {
      id: string;
      content: string;
      cards: AiToolCard[];
    };
  }>("/api/ai/approve", {
    method: "POST",
    body: JSON.stringify({ approvalId, conversationId }),
  });

export const cancelAiAction = (approvalId: string, conversationId?: string) =>
  apiFetch<{
    ok: boolean;
    message: string;
    assistantMessage?: {
      id: string;
      content: string;
      cards: AiToolCard[];
    };
  }>("/api/ai/cancel", {
    method: "POST",
    body: JSON.stringify({ approvalId, conversationId }),
  });

export async function streamAiChat(params: {
  conversationId?: string;
  message: string;
  onEvent: (event: AiStreamEvent) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const response = await fetch("/api/ai/chat", {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      conversationId: params.conversationId,
      message: params.message,
    }),
    signal: params.signal,
  });

  if (!response.ok) {
    const errBody = await response.json().catch(() => null);
    const msg =
      (errBody && typeof errBody.message === "string" && errBody.message) ||
      `Request failed with status ${response.status}.`;
    throw new ApiError(msg, response.status);
  }

  if (!response.body) {
    throw new ApiError("No response stream received from AI endpoint.", 500);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed) as AiStreamEvent;
        params.onEvent(parsed);
      } catch {
        // Ignore malformed partial frame
      }
    }
  }

  if (buffer.trim()) {
    try {
      const parsed = JSON.parse(buffer.trim()) as AiStreamEvent;
      params.onEvent(parsed);
    } catch {
      // Ignore trailing non-JSON
    }
  }
}
