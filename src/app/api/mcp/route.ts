import { NextRequest, NextResponse } from "next/server";
import {
  MCP_CORS_HEADERS,
  handleMcpHttpRequest,
} from "@/lib/mcp/transport";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS(request: NextRequest) {
  console.info(`[MCP] 204 OPTIONS origin=${request.headers.get("origin") || "-"}`);
  return new NextResponse(null, {
    status: 204,
    headers: MCP_CORS_HEADERS,
  });
}

export async function GET(request: NextRequest) {
  return handleMcpHttpRequest(request);
}

export async function POST(request: NextRequest) {
  return handleMcpHttpRequest(request);
}

export async function DELETE(request: NextRequest) {
  return handleMcpHttpRequest(request);
}
