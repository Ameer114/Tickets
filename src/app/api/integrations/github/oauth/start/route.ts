import crypto from "crypto";
import { NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import { signOAuthState } from "@/lib/crypto";
import { getGitHubOAuthCredentials } from "@/services/github-config.service";

export const GET = withAuth(async (request, user) => {
  const { clientId, configured } = await getGitHubOAuthCredentials();

  if (!configured || !clientId) {
    const redirectUrl = new URL("/settings", request.nextUrl.origin);
    redirectUrl.searchParams.set("tab", "integrations");
    redirectUrl.searchParams.set("githubError", "oauth_not_configured");
    return NextResponse.redirect(redirectUrl);
  }

  const nonce = crypto.randomUUID();
  const signedState = await signOAuthState({ userId: user.id, nonce });
  const callbackUrl = new URL(
    "/api/integrations/github/oauth/callback",
    request.nextUrl.origin
  ).toString();

  const authorizeUrl = new URL("https://github.com/login/oauth/authorize");
  authorizeUrl.searchParams.set("client_id", clientId);
  authorizeUrl.searchParams.set("redirect_uri", callbackUrl);
  authorizeUrl.searchParams.set("scope", "repo read:user");
  authorizeUrl.searchParams.set("state", signedState);

  const response = NextResponse.redirect(authorizeUrl);
  response.cookies.set("gh_oauth_nonce", nonce, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 600,
    path: "/",
  });

  return response;
});
