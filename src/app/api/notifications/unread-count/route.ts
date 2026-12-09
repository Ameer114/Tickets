
import { NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
  getUnreadNotificationCount,
} from "@/services/notification.service";

export const GET = withAuth(async (request, user) => {
  const count = await getUnreadNotificationCount(user.id);

  return NextResponse.json(
    { unreadCount: count },
    { status: 200 }
  );
});
