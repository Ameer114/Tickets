import { NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
  disconnectPlatformGitHubConfig,
  getPlatformGitHubConfigForAdmin,
  savePlatformGitHubConfig,
} from "@/services/github-config.service";

export const GET = withAuth(async (_request, user) => {
  const result = await getPlatformGitHubConfigForAdmin(user.id);
  if ("error" in result) {
    return NextResponse.json(
      { message: result.error },
      { status: result.status }
    );
  }
  return NextResponse.json(result, { status: 200 });
});

export const PUT = withAuth(async (request, user) => {
  try {
    const body = await request.json();
    const result = await savePlatformGitHubConfig(user.id, {
      appId: typeof body.appId === "string" ? body.appId : undefined,
      installationId:
        typeof body.installationId === "string"
          ? body.installationId
          : undefined,
      organization:
        typeof body.organization === "string" ? body.organization : undefined,
      privateKeyPem:
        typeof body.privateKeyPem === "string" ? body.privateKeyPem : undefined,
      webhookSecret:
        typeof body.webhookSecret === "string" ? body.webhookSecret : undefined,
      defaultVisibility:
        body.defaultVisibility === "public"
          ? "public"
          : body.defaultVisibility === "private"
            ? "private"
            : undefined,
      allowVisibilityChoice:
        typeof body.allowVisibilityChoice === "boolean"
          ? body.allowVisibilityChoice
          : undefined,
      defaultBaseBranch:
        typeof body.defaultBaseBranch === "string"
          ? body.defaultBaseBranch
          : undefined,
      oauthClientId:
        typeof body.oauthClientId === "string" ? body.oauthClientId : undefined,
      oauthClientSecret:
        typeof body.oauthClientSecret === "string"
          ? body.oauthClientSecret
          : undefined,
      vapidPublicKey:
        typeof body.vapidPublicKey === "string"
          ? body.vapidPublicKey
          : undefined,
      vapidPrivateKey:
        typeof body.vapidPrivateKey === "string"
          ? body.vapidPrivateKey
          : undefined,
      vapidSubject:
        typeof body.vapidSubject === "string" ? body.vapidSubject : undefined,
    });

    if ("error" in result) {
      return NextResponse.json(
        { message: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json(
      {
        message: "GitHub App configuration saved securely.",
        ...result,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Save GitHub platform config error:", error);
    return NextResponse.json(
      { message: "Failed to save GitHub configuration." },
      { status: 500 }
    );
  }
});

export const DELETE = withAuth(async (_request, user) => {
  const result = await disconnectPlatformGitHubConfig(user.id);
  if ("error" in result) {
    return NextResponse.json(
      { message: result.error },
      { status: result.status }
    );
  }
  return NextResponse.json(
    {
      message: "GitHub integration disconnected.",
      ...result,
    },
    { status: 200 }
  );
});
