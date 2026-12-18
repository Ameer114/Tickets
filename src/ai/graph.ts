import {
  AIMessage,
  SystemMessage,
  ToolMessage,
} from "@langchain/core/messages";
import { END, START, StateGraph, interrupt } from "@langchain/langgraph";
import { AI_CONFIG, createGroqChatModel } from "./config";
import type { AgentContext } from "./middleware/auth-context";
import { buildAgentSystemPrompt } from "./prompts/system-prompt";
import { createOrGetPendingApproval } from "./services/approval.service";
import { aiCheckpointer } from "./services/checkpointer.service";
import { trimMessagesForContext } from "./services/conversation.service";
import { AgentGraphAnnotation, type AgentGraphStateType, type AgentToolCard } from "./state";
import { buildAgentToolRegistry } from "./tools";
import { toolFailure, type StructuredToolPayload } from "./utils/errors";

export type ResumeDecision = {
  approvalId: string;
  approved: boolean;
  resultJson?: string;
  errorMessage?: string;
};

export function buildAgentGraph(ctx: AgentContext) {
  const registry = buildAgentToolRegistry(ctx);
  const model = createGroqChatModel().bindTools(registry.langchainTools);

  async function llmNode(state: AgentGraphStateType) {
    if (state.iterations >= AI_CONFIG.maxToolIterations) {
      return {
        messages: [
          new AIMessage(
            "I reached the maximum number of consecutive tool calls for this turn. Please let me know how you would like to continue."
          ),
        ],
      };
    }

    const windowedMessages = trimMessagesForContext(state.messages);
    const systemPrompt = buildAgentSystemPrompt(ctx);
    const response = await model.invoke([
      new SystemMessage(systemPrompt),
      ...windowedMessages,
    ]);

    return {
      messages: [response],
    };
  }

  function routeAfterLlm(state: AgentGraphStateType) {
    const last = state.messages[state.messages.length - 1];
    if (
      last &&
      "tool_calls" in last &&
      Array.isArray((last as AIMessage).tool_calls) &&
      (last as AIMessage).tool_calls!.length > 0 &&
      state.iterations < AI_CONFIG.maxToolIterations
    ) {
      return "tools";
    }
    return END;
  }

  async function toolExecutorNode(state: AgentGraphStateType) {
    const last = state.messages[state.messages.length - 1] as AIMessage;
    const toolCalls = last.tool_calls ?? [];

    const outMessages: ToolMessage[] = [];
    const producedCards: AgentToolCard[] = [];
    let proposedApprovalInTurn = false;

    for (let idx = 0; idx < toolCalls.length; idx += 1) {
      const tc = toolCalls[idx];
      const toolCallId = tc.id || `${tc.name}:${state.iterations}:${idx}`;
      const reg = registry.byName.get(tc.name);

      if (!reg) {
        outMessages.push(
          new ToolMessage({
            tool_call_id: toolCallId,
            name: tc.name,
            content: JSON.stringify(
              toolFailure(`Tool "${tc.name}" is not available.`, "NOT_FOUND")
            ),
          })
        );
        continue;
      }

      if (!reg.requiresApproval) {
        try {
          const rawOut = await reg.tool.invoke(tc.args ?? {});
          const contentStr =
            typeof rawOut === "string" ? rawOut : JSON.stringify(rawOut);

          try {
            const parsed = JSON.parse(contentStr) as StructuredToolPayload;
            if (parsed.success && parsed.cardType && parsed.data) {
              const normalizedData =
                typeof parsed.data === "object" && parsed.data !== null
                  ? (parsed.data as Record<string, unknown>)
                  : { value: parsed.data };
              producedCards.push({
                toolName: tc.name,
                cardType: parsed.cardType,
                message: parsed.message,
                data: normalizedData,
              });
            }
          } catch {
            // Non-JSON string output safely ignored for structured card extraction
          }

          outMessages.push(
            new ToolMessage({
              tool_call_id: toolCallId,
              name: tc.name,
              content: contentStr,
            })
          );
        } catch (err) {
          outMessages.push(
            new ToolMessage({
              tool_call_id: toolCallId,
              name: tc.name,
              content: JSON.stringify(
                toolFailure(
                  err instanceof Error ? err.message : "Tool execution error.",
                  "INTERNAL_ERROR"
                )
              ),
            })
          );
        }
        continue;
      }

      // Mutating tool: only one interactive confirmation gate per tool batch
      if (proposedApprovalInTurn) {
        outMessages.push(
          new ToolMessage({
            tool_call_id: toolCallId,
            name: tc.name,
            content: JSON.stringify(
              toolFailure(
                "Please propose one confirmed action at a time after the current confirmation completes.",
                "CONFLICT"
              )
            ),
          })
        );
        continue;
      }

      const rawArgs = (tc.args ?? {}) as Record<string, unknown>;
      const desc = reg.describeApproval
        ? await reg.describeApproval(rawArgs, ctx)
        : {
            allowed: false,
            errorMessage: "Tool lacks approval validation handler.",
            actionLabel: tc.name,
            targetSummary: tc.name,
          };

      if (!desc.allowed) {
        outMessages.push(
          new ToolMessage({
            tool_call_id: toolCallId,
            name: tc.name,
            content: JSON.stringify(
              toolFailure(
                desc.errorMessage || "You are not authorized for this action.",
                "FORBIDDEN"
              )
            ),
          })
        );
        continue;
      }

      proposedApprovalInTurn = true;
      const approvalPayload = await createOrGetPendingApproval({
        ctx,
        threadId: ctx.conversationId,
        interruptId: toolCallId,
        toolName: tc.name,
        actionLabel: desc.actionLabel,
        targetSummary: desc.targetSummary,
        rawArgs,
        sanitizedArgs: desc.sanitizedArgs ?? rawArgs,
      });

      // Pause LangGraph cleanly and return decision on Command({ resume })
      const decision = interrupt<typeof approvalPayload, ResumeDecision>(
        approvalPayload
      );

      if (!decision || !decision.approved) {
        const cancelMsg =
          decision?.errorMessage ||
          `Action "${approvalPayload.actionLabel}" was cancelled by the user.`;
        outMessages.push(
          new ToolMessage({
            tool_call_id: toolCallId,
            name: tc.name,
            content: JSON.stringify(toolFailure(cancelMsg, "CONFLICT")),
          })
        );
        continue;
      }

      const resultStr =
        decision.resultJson ||
        JSON.stringify(
          toolFailure(
            "Action completed without response payload.",
            "INTERNAL_ERROR"
          )
        );

      try {
        const parsed = JSON.parse(resultStr) as StructuredToolPayload;
        if (parsed.success && parsed.cardType && parsed.data) {
          const normalizedData =
            typeof parsed.data === "object" && parsed.data !== null
              ? (parsed.data as Record<string, unknown>)
              : { value: parsed.data };
          producedCards.push({
            toolName: tc.name,
            cardType: parsed.cardType,
            message: parsed.message,
            data: normalizedData,
          });
        }
      } catch {
        // Ignore parse issues
      }

      outMessages.push(
        new ToolMessage({
          tool_call_id: toolCallId,
          name: tc.name,
          content: resultStr,
        })
      );
    }

    return {
      messages: outMessages,
      toolCards: producedCards,
      iterations: state.iterations + 1,
    };
  }

  const workflow = new StateGraph(AgentGraphAnnotation)
    .addNode("llm", llmNode)
    .addNode("tools", toolExecutorNode)
    .addEdge(START, "llm")
    .addConditionalEdges("llm", routeAfterLlm, {
      tools: "tools",
      [END]: END,
    })
    .addEdge("tools", "llm");

  return workflow.compile({ checkpointer: aiCheckpointer });
}
