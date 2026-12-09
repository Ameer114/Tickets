import { NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import { releaseTicket } from "@/services/ticket.service";
import { syncTicketBranchPermissions } from "@/services/github-provisioning.service";

export const POST = withAuth(async (_request, user, context) => {
  try {
    const { projectId, ticketId } = await context!.params;

    const result = await releaseTicket(projectId, ticketId, user.id);

    if ("error" in result) {
      return NextResponse.json(
        { message: result.error },
        { status: result.status }
      );
    }

    let githubPermission: unknown = null;
    try {
      githubPermission = await syncTicketBranchPermissions({
        projectId,
        ticketId,
        previousAssigneeId: result.previousAssigneeId ?? null,
        newAssigneeId: null,
        actorUserId: user.id,
      });
    } catch (ghError) {
      console.error("Release ticket GitHub revoke error:", ghError);
      githubPermission = {
        status: "FAILED",
        error: "Ticket released, but branch permission revocation failed.",
      };
    }

    return NextResponse.json(
      {
        message: "Ticket released back to available tasks.",
        ticket: result.ticket,
        githubPermission,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Release ticket error:", error);
    return NextResponse.json(
      { message: "Failed to release ticket." },
      { status: 500 }
    );
  }
});
