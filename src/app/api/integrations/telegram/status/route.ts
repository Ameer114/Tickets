import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withAuth } from "@/middlewares/withAuth";
import {
  disconnectTelegramAccount,
  getTelegramConnectionStatus,
  updateTelegramNotificationPreference,
} from "@/services/telegram.service";

const updatePrefSchema = z.object({
  notificationsEnabled: z.boolean(),
});

export const GET = withAuth(async (request: NextRequest, user) => {
  try {
    const status = await getTelegramConnectionStatus(user.id, request);
    return NextResponse.json(status, { status: 200 });
  } catch (err) {
    console.error(
      "Get Telegram status error:",
      err instanceof Error ? err.message : "Unknown error"
    );
    return NextResponse.json(
      { message: "Failed to load Telegram integration status." },
      { status: 500 }
    );
  }
});

export const PATCH = withAuth(async (request: NextRequest, user) => {
  try {
    const body = await request.json().catch(() => null);
    const parsed = updatePrefSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { message: "notificationsEnabled boolean is required." },
        { status: 400 }
      );
    }

    const result = await updateTelegramNotificationPreference(
      user.id,
      parsed.data.notificationsEnabled
    );

    if (!result.ok) {
      return NextResponse.json(
        { message: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json(
      {
        message: "Telegram notification preference updated.",
        connection: result.connection,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error(
      "Update Telegram preference error:",
      err instanceof Error ? err.message : "Unknown error"
    );
    return NextResponse.json(
      { message: "Failed to update Telegram notification preference." },
      { status: 500 }
    );
  }
});

export const DELETE = withAuth(async (_request: NextRequest, user) => {
  try {
    await disconnectTelegramAccount(user.id);
    return NextResponse.json(
      { message: "Telegram account disconnected." },
      { status: 200 }
    );
  } catch (err) {
    console.error(
      "Disconnect Telegram error:",
      err instanceof Error ? err.message : "Unknown error"
    );
    return NextResponse.json(
      { message: "Failed to disconnect Telegram account." },
      { status: 500 }
    );
  }
});
