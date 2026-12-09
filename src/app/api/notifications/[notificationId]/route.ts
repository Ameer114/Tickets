
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
  markNotificationAsRead,
} from "@/services/notification.service";

type Context = {
  params: Promise<{
    notificationId: string;
  }>;
};

export const PATCH = withAuth(
  async (
    request: NextRequest,
    user,
    context
  ) => {
    const { notificationId } = await context!.params;

    const result = await markNotificationAsRead(
      notificationId,
      user.id
    );

    if ("error" in result) {
      return NextResponse.json(
        { error: result.error },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { message: "Notification marked as read" },
      { status: 200 }
    );
  }
);
