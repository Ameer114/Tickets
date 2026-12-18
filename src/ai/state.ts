import { Annotation, messagesStateReducer } from "@langchain/langgraph";
import type { BaseMessage } from "@langchain/core/messages";
import type { ToolCardType } from "./utils/errors";

export type AgentToolCard = {
  toolName: string;
  cardType: ToolCardType;
  message: string;
  data: Record<string, unknown>;
};

export const AgentGraphAnnotation = Annotation.Root({
  messages: Annotation<BaseMessage[]>({
    reducer: messagesStateReducer,
    default: () => [],
  }),
  toolCards: Annotation<AgentToolCard[]>({
    reducer: (prev, next) => (next.length === 0 ? [] : [...prev, ...next]),
    default: () => [],
  }),
  iterations: Annotation<number>({
    reducer: (_prev, next) => next,
    default: () => 0,
  }),
});

export type AgentGraphStateType = typeof AgentGraphAnnotation.State;
