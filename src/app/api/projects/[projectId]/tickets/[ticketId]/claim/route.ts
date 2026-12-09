
import { NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import { claimTicket } from "@/services/ticket.service";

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

        return NextResponse.json(
            {
                message: "Ticket successfully assigned to you.",
                ticket: result.ticket,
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
