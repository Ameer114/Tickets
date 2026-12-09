
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
    createJoinRequest,
    getProjectJoinRequests,
} from "@/services/join-request.service";

type Context = {
    params: Promise<{ projectId: string }>;
};

// View requests (Team Lead only)
export const GET = withAuth(async (
    request: NextRequest,
    user,
    context
) => {
    const { projectId } = await context!.params;

    const result = await getProjectJoinRequests(projectId, user.id);

    if ("error" in result) {
        return NextResponse.json(
            { error: result.error },
            { status: 403 }
        );
    }

    return NextResponse.json(result);
});

// Request to join a project
export const POST = withAuth(async (
    request: NextRequest,
    user,
    context
) => {
    const { projectId } = await context!.params;

    try {
        const body = await request.json();

        if (
            body.message !== undefined &&
            typeof body.message !== "string"
        ) {
            return NextResponse.json(
                { error: "Message must be a string" },
                { status: 400 }
            );
        }

        const result = await createJoinRequest(
            projectId,
            user.id,
            body.message
        );

        if ("error" in result) {
            return NextResponse.json(
                { error: result.error },
                { status: 400 }
            );
        }

        return NextResponse.json(result, { status: 201 });
    } catch {
        return NextResponse.json(
            { error: "Invalid request body" },
            { status: 400 }
        );
    }
});
