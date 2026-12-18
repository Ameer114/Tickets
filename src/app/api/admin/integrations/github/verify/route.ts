import { NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import { verifyPlatformGitHubConfig } from "@/services/github-config.service";

export const POST = withAuth(async (_request, user) => {
  try {
    const result = await verifyPlatformGitHubConfig(user.id);
    if ("error" in result) {
      return NextResponse.json(
        { message: result.error, config: "config" in result ? result.config : undefined },
        { status: result.status }
      );
    }

    return NextResponse.json(
      {
        message: "GitHub App connection verified successfully.",
        ...result,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Verify GitHub integration error:", error);
    return NextResponse.json(
      { message: "Failed to verify GitHub connection." },
      { status: 500 }
    );
  }
});
