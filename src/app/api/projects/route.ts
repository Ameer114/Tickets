
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
  createProject,
  getProjects,
} from "@/services/project.service";

// GET - Fetch projects belonging to the logged-in user
export const GET = withAuth(async (request, user) => {
  const projects = await getProjects(user.id);

  return NextResponse.json({
    message: "Projects fetched successfully",
    projects,
  });
});

// POST - Create a new project
export const POST = withAuth(async (request, user) => {
  try {
    const body = await request.json();
    const { name, description, projectKey } = body;

    // Validate required fields
    if (
      typeof name !== "string" ||
      typeof projectKey !== "string" ||
      !name.trim() ||
      !projectKey.trim()
    ) {
      return NextResponse.json(
        { message: "Project name and project key are required" },
        { status: 400 }
      );
    }

    if (
      description !== undefined &&
      description !== null &&
      typeof description !== "string"
    ) {
      return NextResponse.json(
        { message: "Description must be a string" },
        { status: 400 }
      );
    }

    const project = await createProject({
      name,
      description,
      projectKey,
      createdById: user.id,
    });

    return NextResponse.json(
      {
        message: "Project created successfully",
        project,
      },
      { status: 201 }
    );

  } catch (error) {
    // Handle duplicate project key
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { message: "This project key is already in use" },
        { status: 409 }
      );
    }

    console.error("Create project error:", error);

    return NextResponse.json(
      { message: "Internal server error" },
      { status: 500 }
    );
  }
});
