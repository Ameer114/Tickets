
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import { getTicketActivity } from "@/services/activity.service";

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

    const result = await getTicketActivity(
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
      { activities: result.activities },
      { status: 200 }
    );
  }
);
