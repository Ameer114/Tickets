import { NextRequest, NextResponse } from "next/server";
import { registerDynamicClient } from "@/lib/oauth/clients";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Cache-Control": "no-store",
};

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json(
      {
        error: "invalid_client_metadata",
        error_description: "Request body must be valid JSON.",
      },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const res = await registerDynamicClient(body);
  if ("error" in res) {
    return NextResponse.json(
      {
        error: res.error,
        error_description: res.description,
      },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  return NextResponse.json(res.client, { status: 201, headers: CORS_HEADERS });
}
