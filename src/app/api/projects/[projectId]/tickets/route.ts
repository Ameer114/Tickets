
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
  createTicket,
  getProjectTickets,
} from "@/services/ticket.service";
import {
  provisionTicketBranch,
  syncTicketBranchPermissions,
} from "@/services/github-provisioning.service";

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

    let githubBranch: unknown = null;
    let githubPermission: unknown = null;
    if (result.ticket.githubBranchEnabled) {
      try {
        githubBranch = await provisionTicketBranch({
          projectId,
          ticketId: result.ticket.id,
          actorUserId: user.id,
        });
        if (result.ticket.assigneeId) {
          githubPermission = await syncTicketBranchPermissions({
            projectId,
            ticketId: result.ticket.id,
            previousAssigneeId: null,
            newAssigneeId: result.ticket.assigneeId,
            actorUserId: user.id,
          });
        }
      } catch (ghError) {
        console.error("Ticket GitHub branch provisioning error:", ghError);
        githubBranch = {
          status: "FAILED",
          error: "Branch provisioning failed. You can retry from ticket details.",
        };
      }
    } else {
      githubBranch = { skipped: true, disabled: true };
    }

    return NextResponse.json(
      {
        message: "Ticket created successfully.",
        ticket: result.ticket,
        github: {
          branch: githubBranch,
          permission: githubPermission,
        },
      },
      { status: 201 }
    );
  }
);
