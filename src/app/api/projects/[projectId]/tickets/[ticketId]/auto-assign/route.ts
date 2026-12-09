import { NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import { autoAssignTicket } from "@/services/ticket.service";
import { syncTicketBranchPermissions } from "@/services/github-provisioning.service";

export const POST = withAuth(async (_request, user, context) => {
  try {
    const { projectId, ticketId } = await context!.params;

    const result = await autoAssignTicket(projectId, ticketId, user.id);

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
        previousAssigneeId: null,
        newAssigneeId: result.selectedDeveloper.userId,
        actorUserId: user.id,
      });
    } catch (ghError) {
      console.error("Auto-assign GitHub branch permission error:", ghError);
      githubPermission = {
        status: "FAILED",
        error:
          "Ticket was auto-assigned, but GitHub branch permission sync encountered an error.",
      };
    }

    return NextResponse.json(
      {
        message: `Ticket automatically assigned to ${
          result.selectedDeveloper.name ||
          result.selectedDeveloper.email ||
          "Developer"
        } based on workload balancing.`,
        ticket: result.ticket,
        selectedDeveloper: result.selectedDeveloper,
        workloads: result.workloads,
        githubPermission,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Auto-assign ticket error:", error);
    return NextResponse.json(
      { message: "Failed to automatically assign ticket." },
      { status: 500 }
    );
  }
});
