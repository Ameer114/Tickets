
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
  updateProjectFeature,
  deleteProjectFeature,
} from "@/services/project.service";

const allowedStatuses = [
  "PLANNED",
  "IN_PROGRESS",
  "COMPLETED",
] as const;

// PATCH - Update feature
export const PATCH = withAuth(async (request, user, context) => {
  const { projectId, featureId } = await context!.params;

  let body;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { message: "Invalid JSON body" },
      { status: 400 }
    );
  }

  const { name, description, status } = body ?? {};

  if (
    name !== undefined &&
    (typeof name !== "string" || !name.trim())
  ) {
    return NextResponse.json(
      { message: "Feature name must be a non-empty string" },
      { status: 400 }
    );
  }

  if (
    description !== undefined &&
    description !== null &&
    typeof description !== "string"
  ) {
    return NextResponse.json(
      { message: "Description must be a string or null" },
      { status: 400 }
    );
  }

  if (
    status !== undefined &&
    !allowedStatuses.includes(status)
  ) {
    return NextResponse.json(
      { message: "Invalid feature status" },
      { status: 400 }
    );
  }

  if (
    name === undefined &&
    description === undefined &&
    status === undefined
  ) {
    return NextResponse.json(
      { message: "Provide at least one field to update" },
      { status: 400 }
    );
  }

  try {
    const result = await updateProjectFeature(
      projectId,
      featureId,
      user.id,
      {
        name: name?.trim(),
        description:
          description === undefined
            ? undefined
            : description === null
              ? null
              : description.trim(),
        status,
      }
    );

    if ("error" in result) {
      if (result.error === "FORBIDDEN") {
        return NextResponse.json(
          { message: "Only TEAM_LEAD and TEACHER can update features" },
          { status: 403 }
        );
      }

      return NextResponse.json(
        { message: "Feature not found" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      message: "Feature updated successfully",
      feature: result.feature,
    });

  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { message: "A feature with this name already exists in this project" },
        { status: 409 }
      );
    }

    console.error("Update feature error:", error);

    return NextResponse.json(
      { message: "Internal server error" },
      { status: 500 }
    );
  }
});

// DELETE - Delete feature
export const DELETE = withAuth(async (request, user, context) => {
  const { projectId, featureId } = await context!.params;

  const result = await deleteProjectFeature(
    projectId,
    featureId,
    user.id
  );

  if ("error" in result) {
    if (result.error === "FORBIDDEN") {
      return NextResponse.json(
        { message: "Only TEAM_LEAD and TEACHER can delete features" },
        { status: 403 }
      );
    }

    return NextResponse.json(
      { message: "Feature not found" },
      { status: 404 }
    );
  }

  return NextResponse.json({
    message: "Feature deleted successfully",
  });
});


