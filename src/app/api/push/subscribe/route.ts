import { NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
  getVapidStatus,
  removePushSubscription,
  savePushSubscription,
} from "@/services/push.service";

export const GET = withAuth(async () => {
  return NextResponse.json(await getVapidStatus(), { status: 200 });
});

export const POST = withAuth(async (request, user) => {
  try {
    const body = await request.json();
    const endpoint = typeof body?.endpoint === "string" ? body.endpoint : "";
    const p256dh =
      typeof body?.keys?.p256dh === "string" ? body.keys.p256dh : "";
    const auth = typeof body?.keys?.auth === "string" ? body.keys.auth : "";

    if (!endpoint || !p256dh || !auth) {
      return NextResponse.json(
        { message: "Invalid push subscription payload." },
        { status: 400 }
      );
    }

    const saved = await savePushSubscription(user.id, {
      endpoint,
      keys: { p256dh, auth },
    });

    return NextResponse.json(
      { message: "Push notifications subscribed.", id: saved.id },
      { status: 201 }
    );
  } catch (error) {
    console.error("Push subscribe error:", error);
    return NextResponse.json(
      { message: "Failed to save push subscription." },
      { status: 500 }
    );
  }
});

export const DELETE = withAuth(async (request, user) => {
  try {
    let endpoint: string | undefined;
    try {
      const body = await request.json();
      if (typeof body?.endpoint === "string") endpoint = body.endpoint;
    } catch {
      // Optional body; removes all subscriptions for user if omitted
    }

    await removePushSubscription(user.id, endpoint);
    return NextResponse.json(
      { message: "Push notifications unsubscribed." },
      { status: 200 }
    );
  } catch (error) {
    console.error("Push unsubscribe error:", error);
    return NextResponse.json(
      { message: "Failed to remove push subscription." },
      { status: 500 }
    );
  }
});
