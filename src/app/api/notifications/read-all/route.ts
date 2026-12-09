
import { NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
    markAllNotificationsAsRead,
} from "@/services/notification.service";

export const PATCH = withAuth(async (request, user) => {
    const result = await markAllNotificationsAsRead(user.id);

    return NextResponse.json(
        {
            message: "All notifications marked as read",
            updatedCount: result.count,
        },
        { status: 200 }
    );
});
