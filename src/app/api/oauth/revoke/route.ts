import { NextRequest, NextResponse } from "next/server";
import { revokeTokenByValue } from "@/lib/oauth/revocation";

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
  const ct = request.headers.get("content-type")?.toLowerCase() ?? "";
  let token = "";
  let hint: string | null = null;
  let clientId: string | null = null;

  if (ct.includes("application/json")) {
    const json = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    token = typeof json?.token === "string" ? json.token : "";
    hint = typeof json?.token_type_hint === "string" ? json.token_type_hint : null;
    clientId = typeof json?.client_id === "string" ? json.client_id : null;
  } else {
    const text = await request.text();
    const params = new URLSearchParams(text);
    token = params.get("token") ?? "";
    hint = params.get("token_type_hint");
    clientId = params.get("client_id");
  }

  if (!token.trim()) {
    return NextResponse.json(
      { error: "invalid_request", error_description: "token is required." },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  await revokeTokenByValue({
    token: token.trim(),
    tokenTypeHint: hint,
    clientId,
  });

  // RFC 7009 always responds 200 OK once request format is valid
  return NextResponse.json({ revoked: true }, { status: 200, headers: CORS_HEADERS });
}
