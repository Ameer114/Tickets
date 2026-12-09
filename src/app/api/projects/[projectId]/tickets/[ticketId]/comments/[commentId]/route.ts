
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
  deleteComment,
  updateComment,
} from "@/services/comment.service";

type Context = {
  params: Promise<{
    projectId: string;
    ticketId: string;
    commentId: string;
  }>;
};

export const PATCH = withAuth(
  async (request: NextRequest, user, context) => {
    const { projectId, ticketId, commentId } =
      await (context as Context).params;

    const body = await request.json();

    const result = await updateComment(
      projectId,
      ticketId,
      commentId,
      user.id,
      body.content
    );

    if ("error" in result) {
      return NextResponse.json(
        { message: result.error },
        { status: 403 }
      );
    }

    return NextResponse.json(
      {
        message: "Comment updated successfully.",
        comment: result.comment,
      },
      { status: 200 }
    );
  }
);

export const DELETE = withAuth(
  async (request: NextRequest, user, context) => {
    const { projectId, ticketId, commentId } =
      await (context as Context).params;

    const result = await deleteComment(
      projectId,
      ticketId,
      commentId,
      user.id
    );

    if ("error" in result) {
      return NextResponse.json(
        { message: result.error },
        { status: 403 }
      );
    }

    return NextResponse.json(result, { status: 200 });
  }
);
