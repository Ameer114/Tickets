import {
  AIMessage,
  BaseMessage,
  HumanMessage,
} from "@langchain/core/messages";
import { Command, INTERRUPT } from "@langchain/langgraph";
import type { AgentContext } from "./middleware/auth-context";
import { buildAgentGraph, type ResumeDecision } from "./graph";
import {
  cancelPendingApproval,
  resolveAndExecuteApproval,
  type PendingApprovalPayload,
} from "./services/approval.service";
import {
  appendConversationMessage,
  updateConversationTitleFromPrompt,
} from "./services/conversation.service";
import type { AgentToolCard } from "./state";
import { classifyGroqError } from "./utils/errors";

export type AgentStreamEvent =
  | { type: "status"; text: string }
  | { type: "tool_status"; toolName: string; status: "running" | "done" }
  | { type: "token"; text: string }
  | { type: "cards"; cards: AgentToolCard[] }
  | { type: "approval"; approval: PendingApprovalPayload }
  | { type: "done"; messageId: string; content: string; cards: AgentToolCard[] }
  | { type: "error"; message: string; code?: string };

function extractTextContent(msg: BaseMessage | undefined): string {
  if (!msg) return "";
  if (typeof msg.content === "string") return msg.content;
  if (Array.isArray(msg.content)) {
    return msg.content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) {
          return String((part as { text?: unknown }).text ?? "");
        }
        return "";
      })
      .join("");
  }
  return "";
}

function getLastAiText(messages: BaseMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m instanceof AIMessage || m.getType() === "ai") {
      const txt = extractTextContent(m).trim();
      if (txt) return txt;
    }
  }
  return "";
}

export async function* runAgentChatStream(
  ctx: AgentContext,
  userMessageText: string
): AsyncGenerator<AgentStreamEvent> {
  const cleanPrompt = userMessageText.trim();
  await appendConversationMessage({
    conversationId: ctx.conversationId,
    role: "USER",
    content: cleanPrompt,
  });
  await updateConversationTitleFromPrompt(
    ctx.conversationId,
    ctx.userId,
    cleanPrompt
  );

  const graph = buildAgentGraph(ctx);
  const config = {
    configurable: {
      thread_id: ctx.conversationId,
    },
  };

  yield { type: "status", text: "Thinking..." };

  let finalMessages: BaseMessage[] = [];
  let finalCards: AgentToolCard[] = [];
  let interruptPayload: PendingApprovalPayload | null = null;
  let streamedAssistantText = "";

  try {
    const stream = await graph.stream(
      {
        messages: [new HumanMessage(cleanPrompt)],
        toolCards: [],
        iterations: 0,
      },
      {
        ...config,
        streamMode: ["values", "messages"],
      }
    );

    for await (const [mode, chunk] of stream) {
      if (mode === "messages") {
        const [msg] = chunk as [BaseMessage, unknown];
        const msgType = msg.getType?.();
        if (msgType === "ai" || msgType === "AIMessageChunk") {
          const text = extractTextContent(msg);
          if (text) {
            streamedAssistantText += text;
            yield { type: "token", text };
          }
          const tc = (msg as AIMessage).tool_calls;
          if (Array.isArray(tc) && tc.length > 0) {
            for (const call of tc) {
              if (call.name) {
                yield {
                  type: "tool_status",
                  toolName: call.name,
                  status: "running",
                };
              }
            }
          }
        }
      } else if (mode === "values") {
        const state = chunk as {
          messages?: BaseMessage[];
          toolCards?: AgentToolCard[];
          [INTERRUPT]?: Array<{ value: PendingApprovalPayload }>;
        };
        if (Array.isArray(state.messages)) {
          finalMessages = state.messages;
        }
        if (Array.isArray(state.toolCards)) {
          finalCards = state.toolCards;
        }
        const interrupts = state[INTERRUPT];
        if (Array.isArray(interrupts) && interrupts.length > 0) {
          interruptPayload = interrupts[0].value;
        }
      }
    }

    if (finalCards.length > 0) {
      yield { type: "cards", cards: finalCards };
    }

    if (interruptPayload) {
      const promptMessage = `I have prepared **${interruptPayload.actionLabel}** (${interruptPayload.targetSummary}). Please review and confirm to proceed.`;
      const saved = await appendConversationMessage({
        conversationId: ctx.conversationId,
        role: "ASSISTANT",
        content: promptMessage,
        structuredData: {
          cards: finalCards,
          pendingApproval: interruptPayload,
        },
      });
      yield { type: "approval", approval: interruptPayload };
      yield {
        type: "done",
        messageId: saved.id,
        content: promptMessage,
        cards: finalCards,
      };
      return;
    }

    const finalText =
      getLastAiText(finalMessages) ||
      streamedAssistantText.trim() ||
      "Done.";

    const saved = await appendConversationMessage({
      conversationId: ctx.conversationId,
      role: "ASSISTANT",
      content: finalText,
      structuredData: finalCards.length > 0 ? { cards: finalCards } : undefined,
    });

    yield {
      type: "done",
      messageId: saved.id,
      content: finalText,
      cards: finalCards,
    };
  } catch (err) {
    const classified = classifyGroqError(err);
    const errorMsg = classified.message;
    await appendConversationMessage({
      conversationId: ctx.conversationId,
      role: "ASSISTANT",
      content: `Unable to complete request: ${errorMsg}`,
    });
    yield {
      type: "error",
      message: errorMsg,
      code: String(classified.status),
    };
  }
}

export async function resumeGraphAfterDecision(
  ctx: AgentContext,
  decision: ResumeDecision
) {
  const graph = buildAgentGraph(ctx);
  const config = {
    configurable: {
      thread_id: ctx.conversationId,
    },
  };

  try {
    const out = await graph.invoke(new Command({ resume: decision }), config);
    const messages = (out as { messages?: BaseMessage[] }).messages ?? [];
    const cards = (out as { toolCards?: AgentToolCard[] }).toolCards ?? [];
    const text =
      getLastAiText(messages) ||
      (decision.approved
        ? "Action completed successfully."
        : decision.errorMessage || "Action cancelled.");

    const saved = await appendConversationMessage({
      conversationId: ctx.conversationId,
      role: "ASSISTANT",
      content: text,
      structuredData: cards.length > 0 ? { cards } : undefined,
    });

    return {
      ok: true as const,
      messageId: saved.id,
      content: text,
      cards,
    };
  } catch (err) {
    const classified = classifyGroqError(err);
    const fallbackText = decision.approved
      ? "The confirmed operation executed, though generating the follow-up summary encountered an AI service error."
      : decision.errorMessage || "Action cancelled.";
    const saved = await appendConversationMessage({
      conversationId: ctx.conversationId,
      role: "ASSISTANT",
      content: fallbackText,
    });
    return {
      ok: false as const,
      messageId: saved.id,
      content: fallbackText,
      cards: [] as AgentToolCard[],
      error: classified.message,
    };
  }
}

export async function approveAgentAction(
  ctx: AgentContext,
  approvalId: string
) {
  const execResult = await resolveAndExecuteApproval({
    approvalId,
    userId: ctx.userId,
    globalRole: ctx.globalRole,
    conversationId: ctx.conversationId,
  });

  if (!execResult.ok && !execResult.approval) {
    return {
      ok: false as const,
      status: execResult.status,
      message: execResult.errorMessage,
    };
  }

  const decision: ResumeDecision = {
    approvalId,
    approved: execResult.ok,
    resultJson: execResult.toolResult
      ? JSON.stringify(execResult.toolResult)
      : undefined,
    errorMessage: execResult.errorMessage,
  };

  const resumed = await resumeGraphAfterDecision(ctx, decision);

  return {
    ok: execResult.ok,
    status: execResult.status,
    message: execResult.errorMessage ?? resumed.content,
    assistantMessage: {
      id: resumed.messageId,
      content: resumed.content,
      cards: resumed.cards,
    },
    toolResult: execResult.toolResult,
  };
}

export async function cancelAgentAction(
  ctx: AgentContext,
  approvalId: string
) {
  const cancelRes = await cancelPendingApproval({
    approvalId,
    userId: ctx.userId,
    conversationId: ctx.conversationId,
  });

  if (!cancelRes.ok) {
    return {
      ok: false as const,
      status: cancelRes.status,
      message: cancelRes.errorMessage,
    };
  }

  const resumed = await resumeGraphAfterDecision(ctx, {
    approvalId,
    approved: false,
    errorMessage: `Cancelled action: ${cancelRes.approval.actionLabel}.`,
  });

  return {
    ok: true as const,
    status: 200,
    message: "Action cancelled.",
    assistantMessage: {
      id: resumed.messageId,
      content: resumed.content,
      cards: resumed.cards,
    },
  };
}
