
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
  createProjectInvitation,
  getProjectInvitations,
} from "@/services/invitation.service";

type Context = {
  params: Promise<{ projectId: string }>;
};

export const GET = withAuth(async (
  request: NextRequest,
  user,
  context
) => {
  const { projectId } = await context!.params;

  const result = await getProjectInvitations(projectId, user.id);

  if ("error" in result) {
    return NextResponse.json(
      { error: result.error },
      { status: 403 }
    );
  }

  return NextResponse.json(result);
});

export const POST = withAuth(async (
  request: NextRequest,
  user,
  context
) => {
  const { projectId } = await context!.params;

  try {
    const body = await request.json();
    const { email, role = "DEVELOPER" } = body ?? {};

    if (
      typeof email !== "string" ||
      !email.includes("@") ||
      !["DEVELOPER", "TEACHER"].includes(role)
    ) {
      return NextResponse.json(
        { error: "Valid email and role are required" },
        { status: 400 }
      );
    }

    const result = await createProjectInvitation(
      projectId,
      user.id,
      email,
      role
    );

    if ("error" in result) {
      return NextResponse.json(
        { error: result.error },
        { status: 400 }
      );
    }

    return NextResponse.json(result, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Invalid request body" },
      { status: 400 }
    );
  }
});
