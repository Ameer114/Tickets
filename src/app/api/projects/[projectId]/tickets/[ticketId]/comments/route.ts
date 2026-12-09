
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
  createComment,
  getTicketComments,
} from "@/services/comment.service";

type Context = {
  params: Promise<{
    projectId: string;
    ticketId: string;
  }>;
};

export const GET = withAuth(
  async (request: NextRequest, user, context) => {
    const { projectId, ticketId } =
      await (context as Context).params;

    const result = await getTicketComments(
      projectId,
      ticketId,
      user.id
    );

    if ("error" in result) {
      const status = result.error === "Ticket not found." ? 404 : 403;

      return NextResponse.json(
        { message: result.error },
        { status }
      );
    }

    return NextResponse.json(
      { comments: result.comments },
      { status: 200 }
    );
  }
);

export const POST = withAuth(
  async (request: NextRequest, user, context) => {
    const { projectId, ticketId } =
      await (context as Context).params;

    const body = await request.json();

    const result = await createComment(
      projectId,
      ticketId,
      user.id,
      body.content
    );

    if ("error" in result) {
      const status = result.error === "Ticket not found." ? 404 : 400;

      return NextResponse.json(
        { message: result.error },
        { status }
      );
    }

    return NextResponse.json(
      {
        message: "Comment added successfully.",
        comment: result.comment,
      },
      { status: 201 }
    );
  }
);
