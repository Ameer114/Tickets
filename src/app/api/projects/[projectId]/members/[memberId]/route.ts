
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
  updateProjectMemberRole,
  removeProjectMember,
} from "@/services/project.service";

const allowedRoles = [
  "DEVELOPER",
  "TEACHER",
] as const;

// PATCH - Change member role
export const PATCH = withAuth(async (request, user, context) => {
  const { projectId, memberId } = await context!.params;

  let body;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { message: "Invalid JSON body" },
      { status: 400 }
    );
  }

  const { role } = body ?? {};

  if (
    typeof role !== "string" ||
    !allowedRoles.includes(role as typeof allowedRoles[number])
  ) {
    return NextResponse.json(
      { message: "Invalid project role" },
      { status: 400 }
    );
  }

  const result = await updateProjectMemberRole(
    projectId,
    memberId,
    user.id,
    role as typeof allowedRoles[number]
  );

  if (result.error === "FORBIDDEN") {
    return NextResponse.json(
      { message: "Only TEAM_LEAD can change member roles" },
      { status: 403 }
    );
  }

  if (result.error === "MEMBER_NOT_FOUND") {
    return NextResponse.json(
      { message: "Member not found" },
      { status: 404 }
    );
  }

  if (result.error === "CANNOT_MODIFY_TEAM_LEAD") {
    return NextResponse.json(
      { message: "Cannot modify a TEAM_LEAD through this endpoint" },
      { status: 403 }
    );
  }

  return NextResponse.json({
    message: "Member role updated successfully",
    member: result.member,
  });
});

// DELETE - Remove member
export const DELETE = withAuth(async (request, user, context) => {
  const { projectId, memberId } = await context!.params;

  const result = await removeProjectMember(
    projectId,
    memberId,
    user.id
  );

  if (result.error === "FORBIDDEN") {
    return NextResponse.json(
      { message: "Only TEAM_LEAD can remove members" },
      { status: 403 }
    );
  }

  if (result.error === "MEMBER_NOT_FOUND") {
    return NextResponse.json(
      { message: "Member not found" },
      { status: 404 }
    );
  }

  if (result.error === "CANNOT_REMOVE_TEAM_LEAD") {
    return NextResponse.json(
      { message: "Cannot remove a TEAM_LEAD through this endpoint" },
      { status: 403 }
    );
  }

  return NextResponse.json({
    message: "Member removed successfully",
  });
});
