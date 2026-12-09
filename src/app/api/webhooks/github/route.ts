import { NextRequest, NextResponse } from "next/server";
import { processGitHubWebhook } from "@/services/github-webhook.service";

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    const deliveryId = request.headers.get("x-github-delivery");
    const eventType = request.headers.get("x-github-event");
    const signatureHeader = request.headers.get("x-hub-signature-256");

    if (!deliveryId || !eventType) {
      return NextResponse.json(
        { message: "Missing GitHub webhook delivery headers." },
        { status: 400 }
      );
    }

    const result = await processGitHubWebhook({
      deliveryId,
      eventType,
      signatureHeader,
      rawBody,
    });

    if ("error" in result) {
      return NextResponse.json(
        { message: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    console.error("GitHub webhook endpoint error:", error);
    return NextResponse.json(
      { message: "Webhook handler failed." },
      { status: 500 }
    );
  }
}
