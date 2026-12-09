
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import { respondToInvitation } from "@/services/invitation.service";

type Context = {
    params: Promise<{ invitationId: string }>;
};

export const PATCH = withAuth(async (
    request: NextRequest,
    user,
    context
) => {
    const { invitationId } = await context!.params;

    try {
        const body = await request.json();
        const { decision } = body;

        if (!["ACCEPTED", "REJECTED"].includes(decision)) {
            return NextResponse.json(
                { error: "Decision must be ACCEPTED or REJECTED" },
                { status: 400 }
            );
        }

        const result = await respondToInvitation(
            invitationId,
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
            message: `Invitation ${decision.toLowerCase()}`,
        });
    } catch {
        return NextResponse.json(
            { error: "Invalid request body" },
            { status: 400 }
        );
    }
});
