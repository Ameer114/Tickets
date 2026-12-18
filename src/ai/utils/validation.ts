import crypto from "node:crypto";
import { z } from "zod";

export const AI_LIMITS = {
  maxMessageLength: 4000,
  rateLimitMaxRequests: 30,
  rateLimitWindowMs: 60 * 1000,
} as const;

export const chatRequestSchema = z.object({
  conversationId: z.string().uuid().optional(),
  message: z
    .string()
    .trim()
    .min(1, "Message cannot be empty.")
    .max(
      AI_LIMITS.maxMessageLength,
      `Message exceeds ${AI_LIMITS.maxMessageLength} characters.`
    ),
});

export const createConversationSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
});

export const approvalActionSchema = z.object({
  approvalId: z.string().uuid("Valid approvalId is required."),
  conversationId: z.string().uuid().optional(),
});

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const val = (value as Record<string, unknown>)[key];
      if (val !== undefined) {
        sorted[key] = canonicalize(val);
      }
    }
    return sorted;
  }
  return value;
}

export function hashActionArgs(toolName: string, args: unknown): string {
  const payload = JSON.stringify({
    toolName,
    args: canonicalize(args),
  });
  return crypto.createHash("sha256").update(payload, "utf8").digest("hex");
}

// Lightweight per-user in-memory sliding window rate limiter for AI endpoints
const rateBuckets = new Map<string, number[]>();

export function checkAiRateLimit(userId: string): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  const now = Date.now();
  const windowStart = now - AI_LIMITS.rateLimitWindowMs;
  const timestamps = (rateBuckets.get(userId) ?? []).filter(
    (ts) => ts > windowStart
  );

  if (timestamps.length >= AI_LIMITS.rateLimitMaxRequests) {
    const oldest = timestamps[0];
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + AI_LIMITS.rateLimitWindowMs - now) / 1000)
    );
    rateBuckets.set(userId, timestamps);
    return { allowed: false, retryAfterSeconds };
  }

  timestamps.push(now);
  rateBuckets.set(userId, timestamps);
  return { allowed: true, retryAfterSeconds: 0 };
}
