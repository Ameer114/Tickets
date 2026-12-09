import { NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import { getPlatformGitHubConfigPublic } from "@/services/github-config.service";

export const GET = withAuth(async () => {
  const cfg = await getPlatformGitHubConfigPublic();
  // Return only non-sensitive operational metadata safe for all authenticated users
  return NextResponse.json(
    {
      status: cfg.status,
      configured: cfg.configured,
      organization: cfg.organization,
      defaultVisibility: cfg.defaultVisibility,
      allowVisibilityChoice: cfg.allowVisibilityChoice,
      defaultBaseBranch: cfg.defaultBaseBranch,
      lastVerifiedAt: cfg.lastVerifiedAt,
      oauthClientConfigured: cfg.oauthClientConfigured,
    },
    { status: 200 }
  );
});
