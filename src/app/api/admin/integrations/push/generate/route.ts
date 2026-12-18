import { NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import { generateAndSaveVapidKeys } from "@/services/github-config.service";

export const POST = withAuth(async (request, user) => {
  try {
    let subject: string | undefined;
    try {
      const body = await request.json();
      if (typeof body?.subject === "string") {
        subject = body.subject;
      }
    } catch {
      // optional subject
    }

    const result = await generateAndSaveVapidKeys(user.id, subject);
    if ("error" in result) {
      return NextResponse.json(
        { message: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json(
      {
        message: "VAPID Web Push keys generated and stored encrypted in database.",
        ...result,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Generate VAPID keys error:", error);
    return NextResponse.json(
      { message: "Failed to generate VAPID keys." },
      { status: 500 }
    );
  }
});
