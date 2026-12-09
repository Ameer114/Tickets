
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
  getNotifications,
  createNotification,
} from "@/services/notification.service";

export const GET = withAuth(async (request, user) => {
  const { searchParams } = new URL(request.url);

  const unreadOnly = searchParams.get("unreadOnly") === "true";
  const limit = Number(searchParams.get("limit") ?? 20);

  const notifications = await getNotifications(
    user.id,
    unreadOnly,
    Number.isFinite(limit) ? limit : 20
  );

  return NextResponse.json(
    { notifications },
    { status: 200 }
  );
});
