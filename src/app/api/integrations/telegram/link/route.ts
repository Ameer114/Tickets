import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import { createTelegramLinkingSession } from "@/services/telegram.service";

export const POST = withAuth(async (request: NextRequest, user) => {
  try {
    const result = await createTelegramLinkingSession(user.id, request);
    if (!result.ok) {
      return NextResponse.json(
        { message: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json(
      {
        deepLink: result.deepLink,
        commandFallback: result.commandFallback,
        botUsername: result.botUsername,
        expiresAt: result.expiresAt,
        expiresInSeconds: result.expiresInSeconds,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error(
      "Create Telegram link token error:",
      err instanceof Error ? err.message : "Unknown error"
    );
    return NextResponse.json(
      { message: "Failed to generate Telegram linking link." },
      { status: 500 }
    );
  }
});
