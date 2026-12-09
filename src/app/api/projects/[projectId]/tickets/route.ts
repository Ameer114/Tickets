
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
  createTicket,
  getProjectTickets,
} from "@/services/ticket.service";

type Context = {
  params: Promise<{ projectId: string }>;
};

export const GET = withAuth(
  async (request: NextRequest, user, context) => {
    const { projectId } = await (context as Context).params;

    const result = await getProjectTickets(projectId, user.id);

    if ("error" in result) {
      return NextResponse.json(
        { message: result.error },
        { status: 403 }
      );
    }

    return NextResponse.json(
      { tickets: result.tickets },
      { status: 200 }
    );
  }
);

export const POST = withAuth(
  async (request: NextRequest, user, context) => {
    const { projectId } = await (context as Context).params;

    const body = await request.json();

    const result = await createTicket(projectId, user.id, body);

    if ("error" in result) {
      return NextResponse.json(
        { message: result.error },
        { status: "status" in result && result.status ? result.status : 400 }
      );
    }

    return NextResponse.json(
      {
        message: "Ticket created successfully.",
        ticket: result.ticket,
      },
      { status: 201 }
    );
  }
);
