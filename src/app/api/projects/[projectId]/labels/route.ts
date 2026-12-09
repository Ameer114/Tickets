
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
  createLabel,
  getProjectLabels,
} from "@/services/label.service";

type Context = {
  params: Promise<{ projectId: string }>;
};

export const GET = withAuth(
  async (request: NextRequest, user, context) => {
    const { projectId } = await (context as Context).params;

    const result = await getProjectLabels(projectId, user.id);

    if ("error" in result) {
      return NextResponse.json(
        { message: result.error },
        { status: 403 }
      );
    }

    return NextResponse.json(
      { labels: result.labels },
      { status: 200 }
    );
  }
);

export const POST = withAuth(
  async (request: NextRequest, user, context) => {
    const { projectId } = await (context as Context).params;
    const body = await request.json();

    const result = await createLabel(
      projectId,
      user.id,
      body.name,
      body.color
    );

    if ("error" in result) {
      return NextResponse.json(
        { message: result.error },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        message: "Label created successfully.",
        label: result.label,
      },
      { status: 201 }
    );
  }
);
