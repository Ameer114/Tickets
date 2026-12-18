import { NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import { verifyOAuthState } from "@/lib/crypto";
import { linkVerifiedGitHubUserAccount } from "@/services/github-config.service";

export const GET = withAuth(async (request, user) => {
  const settingsUrl = new URL("/settings", request.nextUrl.origin);
  settingsUrl.searchParams.set("tab", "integrations");

  const clearNonceAndRedirect = (url: URL) => {
    const res = NextResponse.redirect(url);
    res.cookies.delete("gh_oauth_nonce");
    return res;
  };

  const ghError = request.nextUrl.searchParams.get("error");
  if (ghError) {
    settingsUrl.searchParams.set("githubError", ghError);
    return clearNonceAndRedirect(settingsUrl);
  }

  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const cookieNonce = request.cookies.get("gh_oauth_nonce")?.value;

  if (!code || !state || !cookieNonce) {
    settingsUrl.searchParams.set("githubError", "invalid_oauth_callback");
    return clearNonceAndRedirect(settingsUrl);
  }

  const verifiedState = await verifyOAuthState(state);
  if (
    !verifiedState ||
    verifiedState.userId !== user.id ||
    verifiedState.nonce !== cookieNonce
  ) {
    settingsUrl.searchParams.set("githubError", "state_mismatch");
    return clearNonceAndRedirect(settingsUrl);
  }

  try {
    const connection = await linkVerifiedGitHubUserAccount({
      userId: user.id,
      code,
    });
    settingsUrl.searchParams.set("githubConnected", "1");
    settingsUrl.searchParams.set("githubUser", connection.accountLogin);
    return clearNonceAndRedirect(settingsUrl);
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Failed to verify GitHub account.";
    settingsUrl.searchParams.set("githubError", msg);
    return clearNonceAndRedirect(settingsUrl);
  }
});
