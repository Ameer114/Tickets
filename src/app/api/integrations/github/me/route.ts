import { NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
  disconnectUserGitHubAccount,
  getUserGitHubConnection,
  linkPersonalGitHubToken,
} from "@/services/github-config.service";

export const GET = withAuth(async (_request, user) => {
  const data = await getUserGitHubConnection(user.id);
  return NextResponse.json(data, { status: 200 });
});

export const POST = withAuth(async (request, user) => {
  try {
    const body = await request.json();
    const token = typeof body?.token === "string" ? body.token : "";
    const result = await linkPersonalGitHubToken({
      userId: user.id,
      token,
    });

    if ("error" in result) {
      return NextResponse.json(
        { message: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json(
      {
        message: `Connected verified GitHub account @${result.connection.accountLogin}.`,
        connection: result.connection,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Connect personal GitHub token error:", error);
    return NextResponse.json(
      { message: "Failed to verify and store GitHub connection." },
      { status: 500 }
    );
  }
});

export const DELETE = withAuth(async (_request, user) => {
  const result = await disconnectUserGitHubAccount(user.id);
  return NextResponse.json(
    {
      message: "Your personal GitHub account has been disconnected.",
      ...result,
    },
    { status: 200 }
  );
});
