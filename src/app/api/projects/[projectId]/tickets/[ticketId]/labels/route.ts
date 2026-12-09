
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
    attachLabelToTicket,
    getTicketLabels,
    removeLabelFromTicket,
} from "@/services/label.service";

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

        const result = await getTicketLabels(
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

        return NextResponse.json(
            { labels: result.labels },
            { status: 200 }
        );
    }
);

export const POST = withAuth(
    async (request: NextRequest, user, context) => {
        const { projectId, ticketId } =
            await (context as Context).params;

        const body = await request.json();

        const result = await attachLabelToTicket(
            projectId,
            ticketId,
            body.labelId,
            user.id
        );

        if ("error" in result) {
            return NextResponse.json(
                { message: result.error },
                { status: 400 }
            );
        }

        return NextResponse.json(result, { status: 201 });
    }
);

export const DELETE = withAuth(
    async (request: NextRequest, user, context) => {
        const { projectId, ticketId } =
            await (context as Context).params;

        const { labelId } = await request.json();

        const result = await removeLabelFromTicket(
            projectId,
            ticketId,
            labelId,
            user.id
        );

        if ("error" in result) {
            return NextResponse.json(
                { message: result.error },
                { status: 400 }
            );
        }

        return NextResponse.json(result, { status: 200 });
    }
);
