
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
  deleteTicket,
  getTicketById,
  updateTicket,
} from "@/services/ticket.service";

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

    const result = await getTicketById(
      projectId,
      ticketId,
      user.id
    );

    if ("error" in result) {
      return NextResponse.json(
        { message: result.error },
        { status: result.error === "Ticket not found." ? 404 : 403 }
      );
    }

    return NextResponse.json(
      { ticket: result.ticket },
      { status: 200 }
    );
  }
);

export const PATCH = withAuth(
  async (request: NextRequest, user, context) => {
    const { projectId, ticketId } =
      await (context as Context).params;

    const body = await request.json();

    const result = await updateTicket(
      projectId,
      ticketId,
      user.id,
      body
    );

    if ("error" in result) {
      return NextResponse.json(
        { message: result.error },
        { status: "status" in result && result.status ? result.status : 400 }
      );
    }

    return NextResponse.json(
      {
        message: "Ticket updated successfully.",
        ticket: result.ticket,
      },
      { status: 200 }
    );
  }
);

export const DELETE = withAuth(
  async (request: NextRequest, user, context) => {
    const { projectId, ticketId } =
      await (context as Context).params;

    const result = await deleteTicket(
      projectId,
      ticketId,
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
