
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
  getProjectById,
  updateProject,
  deleteProject,
} from "@/services/project.service";


type RouteContext = {
  params: Promise<{
    projectId: string;
  }>;
};

export const GET = withAuth(
  async (request, user, context) => {
    const { projectId } = await context!.params;

    const project = await getProjectById(projectId, user.id);

    if (!project) {
      return NextResponse.json(
        { message: "Project not found" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      message: "Project fetched successfully",
      project,
    });
  }
);


export const PATCH = withAuth(async (request, user, context) => {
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

  const { name, description } = body;

  // Validate name
  if (
    name !== undefined &&
    (typeof name !== "string" || !name.trim())
  ) {
    return NextResponse.json(
      { message: "Project name must be a non-empty string" },
      { status: 400 }
    );
  }

  // Validate description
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

  if (name === undefined && description === undefined) {
    return NextResponse.json(
      { message: "Provide at least one field to update" },
      { status: 400 }
    );
  }

  const project = await updateProject(
    projectId,
    user.id,
    {
      name: name?.trim(),
      description: description?.trim() ?? description,
    }
  );

  if (!project) {
    return NextResponse.json(
      { message: "Project not found" },
      { status: 404 }
    );
  }

  return NextResponse.json({
    message: "Project updated successfully",
    project,
  });
});


export const DELETE = withAuth(async (request, user, context) => {
  const { projectId } = await context!.params;

  const project = await deleteProject(projectId, user.id);

  if (!project) {
    return NextResponse.json(
      { message: "Project not found or you don't have permission to delete it" },
      { status: 404 }
    );
  }

  return NextResponse.json({
    message: "Project deleted successfully",
    project,
  });
});
