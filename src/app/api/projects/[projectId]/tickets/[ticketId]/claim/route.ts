
import { NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import { claimTicket } from "@/services/ticket.service";
import { syncTicketBranchPermissions } from "@/services/github-provisioning.service";

type Context = {
    params: Promise<{
        projectId: string;
        ticketId: string;
    }>;
};

export const POST = withAuth(async (request, user, context) => {
    try {
        const { projectId, ticketId } = await context!.params;

        const result = await claimTicket(
            projectId,
            ticketId,
            user.id
        );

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
                newAssigneeId: user.id,
                actorUserId: user.id,
            });
        } catch (ghError) {
            console.error("Claim ticket GitHub permission error:", ghError);
            githubPermission = {
                status: "FAILED",
                error: "Ticket was claimed, but GitHub branch access sync encountered an error.",
            };
        }

        return NextResponse.json(
            {
                message: "Ticket successfully assigned to you.",
                ticket: result.ticket,
                githubPermission,
            },
            { status: 200 }
        );
    } catch (error) {
        console.error("Claim ticket error:", error);

        return NextResponse.json(
            { message: "Failed to claim ticket." },
            { status: 500 }
        );
    }
});
