import { NextRequest, NextResponse } from "next/server";
import { runAgentChatStream } from "@/ai/agent";
import { isGroqConfigured } from "@/ai/config";
import {
  authenticateAgentUser,
  buildTrustedAgentContext,
} from "@/ai/middleware/auth-context";
import { createConversation } from "@/ai/services/conversation.service";
import { chatRequestSchema, checkAiRateLimit } from "@/ai/utils/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const user = await authenticateAgentUser(request);
    if (!user) {
      return NextResponse.json(
        { message: "Authentication required." },
        { status: 401 }
      );
    }

    const rate = checkAiRateLimit(user.id);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          message: "Rate limit exceeded. Please wait before sending more messages.",
          retryAfterSeconds: rate.retryAfterSeconds,
        },
        { status: 429 }
      );
    }

    if (!isGroqConfigured()) {
      return NextResponse.json(
        {
          message:
            "AI Assistant is unavailable because GROQ_API_KEY is not configured on the server.",
        },
        { status: 503 }
      );
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = chatRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          message: parsed.error.issues.map((i) => i.message).join("; "),
        },
        { status: 400 }
      );
    }

    let conversationId = parsed.data.conversationId;
    if (!conversationId) {
      const created = await createConversation(user.id);
      conversationId = created.id;
    }

    const ctx = await buildTrustedAgentContext({
      user,
      conversationId,
    });

    if (!ctx) {
      return NextResponse.json(
        { message: "Conversation not found or access denied." },
        { status: 404 }
      );
    }

    const encoder = new TextEncoder();
    const messageText = parsed.data.message;

    const stream = new ReadableStream({
      async start(controller) {
        const writeLine = (payload: unknown) => {
          controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
        };

        try {
          writeLine({ type: "meta", conversationId: ctx.conversationId });
          for await (const event of runAgentChatStream(ctx, messageText)) {
            writeLine(event);
          }
        } catch (err) {
          writeLine({
            type: "error",
            message:
              err instanceof Error
                ? err.message
                : "Unexpected AI streaming error.",
          });
        } finally {
          controller.close();
        }
      },
    });

    return new NextResponse(stream, {
      status: 200,
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
      },
    });
  } catch (error) {
    console.error("AI chat route error:", error);
    return NextResponse.json(
      { message: "Failed to process AI chat request." },
      { status: 500 }
    );
  }
}
