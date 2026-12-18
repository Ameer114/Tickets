import { NextRequest, NextResponse } from "next/server";
import {
  getTelegramWebhookSecret,
  verifyTelegramWebhookSecret,
} from "@/lib/telegram/config";
import { telegramUpdateSchema } from "@/lib/telegram/types";
import { processTelegramWebhookUpdate } from "@/lib/telegram/bot";

export async function POST(request: NextRequest) {
  try {
    if (!getTelegramWebhookSecret()) {
      return NextResponse.json(
        { message: "Telegram webhook secret is not configured." },
        { status: 503 }
      );
    }

    const secretHeader = request.headers.get("x-telegram-bot-api-secret-token");
    if (!verifyTelegramWebhookSecret(secretHeader)) {
      return NextResponse.json(
        { message: "Invalid webhook secret token." },
        { status: 401 }
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { message: "Malformed JSON payload." },
        { status: 400 }
      );
    }

    const parsed = telegramUpdateSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { message: "Invalid Telegram update structure." },
        { status: 400 }
      );
    }

    const result = await processTelegramWebhookUpdate(parsed.data, request);

    return NextResponse.json(
      { ok: true, duplicate: Boolean(result.duplicate) },
      { status: 200 }
    );
  } catch (err) {
    console.error(
      "[Telegram Webhook] Unexpected processing error:",
      err instanceof Error ? err.message : "Unknown error"
    );
    return NextResponse.json(
      { message: "Failed to process Telegram update." },
      { status: 500 }
    );
  }
}
