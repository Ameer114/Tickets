import { ChatGroq } from "@langchain/groq";

export const AI_CONFIG = {
  maxMessageLength: 4000,
  maxToolIterations: 6,
  historyWindowMessages: 24,
  approvalTtlMs: 15 * 60 * 1000,
  rateLimitMaxRequests: 30,
  rateLimitWindowMs: 60 * 1000,
} as const;

export function getGroqModelName(): string {
  return process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-20b";
}

export function isGroqConfigured(): boolean {
  return Boolean(process.env.GROQ_API_KEY?.trim());
}

export function createGroqChatModel() {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "GROQ_API_KEY is not configured on the server. Add GROQ_API_KEY to .env.local or your deployment environment."
    );
  }

  return new ChatGroq({
    apiKey,
    model: getGroqModelName(),
    temperature: 0.1,
    maxRetries: 2,
    streaming: true,
  });
}
