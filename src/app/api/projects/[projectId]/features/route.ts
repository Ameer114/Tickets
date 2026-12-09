
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
  getProjectFeatures,
  createProjectFeature,
} from "@/services/project.service";

// GET - List features
export const GET = withAuth(async (request, user, context) => {
  const { projectId } = await context!.params;

  const features = await getProjectFeatures(
    projectId,
    user.id
  );

  if (!features) {
    return NextResponse.json(
      { message: "Project not found or access denied" },
      { status: 404 }
    );
  }

  return NextResponse.json({
    message: "Features fetched successfully",
    features,
  });
});

// POST - Create feature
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

  const { name, description } = body ?? {};

  if (
    typeof name !== "string" ||
    !name.trim()
  ) {
    return NextResponse.json(
      { message: "Feature name is required" },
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

  try {
    const result = await createProjectFeature(
      projectId,
      user.id,
      { name, description }
    );

    if ("error" in result) {
      return NextResponse.json(
        { message: "Only TEAM_LEAD and TEACHER can create features" },
        { status: 403 }
      );
    }

    return NextResponse.json(
      {
        message: "Feature created successfully",
        feature: result.feature,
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
        { message: "A feature with this name already exists in this project" },
        { status: 409 }
      );
    }

    console.error("Create feature error:", error);

    return NextResponse.json(
      { message: "Internal server error" },
      { status: 500 }
    );
  }
});
