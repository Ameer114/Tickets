import { NextRequest, NextResponse } from "next/server";
import {
  exchangeAuthorizationCode,
  rotateRefreshTokenGrant,
} from "@/lib/oauth/tokens";

const TOKEN_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Cache-Control": "no-store",
  Pragma: "no-cache",
};

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: TOKEN_HEADERS });
}

function parseBasicClientCredentials(authHeader: string | null): {
  clientId?: string;
  clientSecret?: string;
} {
  if (!authHeader || !authHeader.startsWith("Basic ")) return {};
  try {
    const decoded = Buffer.from(authHeader.slice(6), "base64").toString("utf8");
    const idx = decoded.indexOf(":");
    if (idx === -1) return {};
    return {
      clientId: decodeURIComponent(decoded.slice(0, idx)),
      clientSecret: decodeURIComponent(decoded.slice(idx + 1)),
    };
  } catch {
    return {};
  }
}

async function readTokenParams(request: NextRequest) {
  const ct = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (ct.includes("application/json")) {
    const json = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    return new URLSearchParams(
      Object.entries(json ?? {}).reduce<Record<string, string>>((acc, [k, v]) => {
        if (typeof v === "string") acc[k] = v;
        return acc;
      }, {})
    );
  }
  const text = await request.text();
  return new URLSearchParams(text);
}

export async function POST(request: NextRequest) {
  const params = await readTokenParams(request);
  const basic = parseBasicClientCredentials(request.headers.get("authorization"));

  const grantType = params.get("grant_type");
  const clientId = params.get("client_id") || basic.clientId || "";
  const clientSecret = params.get("client_secret") || basic.clientSecret || null;

  if (!clientId) {
    return NextResponse.json(
      {
        error: "invalid_request",
        error_description: "client_id is required.",
      },
      { status: 400, headers: TOKEN_HEADERS }
    );
  }

  if (grantType === "authorization_code") {
    const code = params.get("code") ?? "";
    const redirectUri = params.get("redirect_uri") ?? "";
    const codeVerifier = params.get("code_verifier") ?? "";
    const resource = params.get("resource");

    if (!code || !redirectUri || !codeVerifier) {
      return NextResponse.json(
        {
          error: "invalid_request",
          error_description:
            "code, redirect_uri, and code_verifier are required.",
        },
        { status: 400, headers: TOKEN_HEADERS }
      );
    }

    const res = await exchangeAuthorizationCode({
      code,
      redirectUri,
      clientId,
      clientSecret,
      codeVerifier,
      resource,
    });

    if (!res.ok) {
      console.warn(`[OAuth Token] ${res.status} auth_code error=${res.error} client=${clientId}`);
      return NextResponse.json(
        {
          error: res.error,
          error_description: res.error_description,
        },
        { status: res.status, headers: TOKEN_HEADERS }
      );
    }

    console.info(`[OAuth Token] 200 auth_code client=${clientId}`);
    return NextResponse.json(res.payload, {
      status: 200,
      headers: TOKEN_HEADERS,
    });
  }

  if (grantType === "refresh_token") {
    const refreshToken = params.get("refresh_token") ?? "";
    const scope = params.get("scope");
    const resource = params.get("resource");

    if (!refreshToken) {
      return NextResponse.json(
        {
          error: "invalid_request",
          error_description: "refresh_token is required.",
        },
        { status: 400, headers: TOKEN_HEADERS }
      );
    }

    const res = await rotateRefreshTokenGrant({
      refreshToken,
      clientId,
      clientSecret,
      scope,
      resource,
    });

    if (!res.ok) {
      console.warn(`[OAuth Token] ${res.status} refresh error=${res.error} client=${clientId}`);
      return NextResponse.json(
        {
          error: res.error,
          error_description: res.error_description,
        },
        { status: res.status, headers: TOKEN_HEADERS }
      );
    }

    console.info(`[OAuth Token] 200 refresh client=${clientId}`);
    return NextResponse.json(res.payload, {
      status: 200,
      headers: TOKEN_HEADERS,
    });
  }

  return NextResponse.json(
    {
      error: "unsupported_grant_type",
      error_description:
        "Supported grant types are authorization_code and refresh_token.",
    },
    { status: 400, headers: TOKEN_HEADERS }
  );
}
