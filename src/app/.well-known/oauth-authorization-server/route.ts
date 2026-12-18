import { NextRequest, NextResponse } from "next/server";
import { buildAuthorizationServerMetadata } from "@/lib/oauth/metadata";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, MCP-Protocol-Version",
  "Cache-Control": "no-store",
};

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export function GET(request: NextRequest) {
  return NextResponse.json(buildAuthorizationServerMetadata(request), {
    status: 200,
    headers: CORS_HEADERS,
  });
}
