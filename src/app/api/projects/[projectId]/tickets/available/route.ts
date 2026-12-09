
import { NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import { getAvailableTickets } from "@/services/ticket.service";

type Context = {
    params: Promise<{
        projectId: string;
    }>;
};

export const GET = withAuth(async (request, user, context) => {
    try {
        const { projectId } = await context!.params;

        const result = await getAvailableTickets(
            projectId,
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
                message: "Available tickets fetched successfully.",
                tickets: result.tickets,
            },
            { status: 200 }
        );
    } catch (error) {
        console.error("Get available tickets error:", error);

        return NextResponse.json(
            { message: "Failed to fetch available tickets." },
            { status: 500 }
        );
    }
});
