
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import { reviewJoinRequest } from "@/services/join-request.service";

type Context = {
    params: Promise<{
        projectId: string;
        requestId: string;
    }>;
};

export const PATCH = withAuth(async (
    request: NextRequest,
    user,
    context
) => {
    const { projectId, requestId } = await context!.params;

    try {
        const body = await request.json();
        const { decision } = body;

        if (!["APPROVED", "REJECTED"].includes(decision)) {
            return NextResponse.json(
                { error: "Decision must be APPROVED or REJECTED" },
                { status: 400 }
            );
        }

        const result = await reviewJoinRequest(
            projectId,
            requestId,
            user.id,
            decision
        );

        if ("error" in result) {
            return NextResponse.json(
                { error: result.error },
                { status: 400 }
            );
        }

        return NextResponse.json({
            message: `Join request ${decision.toLowerCase()}`,
        });
    } catch {
        return NextResponse.json(
            { error: "Invalid request body" },
            { status: 400 }
        );
    }
});
