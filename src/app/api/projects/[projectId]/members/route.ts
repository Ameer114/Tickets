
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
  getProjectMembers,
  addProjectMember,
} from "@/services/project.service";

const allowedRoles = [
  "DEVELOPER",
  "TEACHER",
] as const;

// GET - List project members
export const GET = withAuth(async (request, user, context) => {
  const { projectId } = await context!.params;

  const members = await getProjectMembers(
    projectId,
    user.id
  );

  if (!members) {
    return NextResponse.json(
      { message: "Project not found or access denied" },
      { status: 404 }
    );
  }

  return NextResponse.json({
    message: "Project members fetched successfully",
    members,
  });
});

// POST - Add a project member
export const POST = withAuth(async (request, user, context) => {
  const { projectId } = await context!.params;

  let body;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { message: "Invalid JSON body" },
      { status: 400 }
    );
  }

  const { email, role = "DEVELOPER" } = body ?? {};

  if (
    typeof email !== "string" ||
    !email.trim()
  ) {
    return NextResponse.json(
      { message: "Valid email is required" },
      { status: 400 }
    );
  }

  if (
    typeof role !== "string" ||
    !allowedRoles.includes(role as typeof allowedRoles[number])
  ) {
    return NextResponse.json(
      { message: "Invalid project role" },
      { status: 400 }
    );
  }

  try {
    const result = await addProjectMember(
      projectId,
      user.id,
      email,
      role as typeof allowedRoles[number]
    );

    if (result.error === "FORBIDDEN") {
      return NextResponse.json(
        { message: "Only TEAM_LEAD can add members" },
        { status: 403 }
      );
    }

    if (result.error === "USER_NOT_FOUND") {
      return NextResponse.json(
        { message: "No registered user found with this email" },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        message: "Member added successfully",
        member: result.member,
      },
      { status: 201 }
    );

  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { message: "User is already a member of this project" },
        { status: 409 }
      );
    }

    console.error("Add member error:", error);

    return NextResponse.json(
      { message: "Internal server error" },
      { status: 500 }
    );
  }
});
