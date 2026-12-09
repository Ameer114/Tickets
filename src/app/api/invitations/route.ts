
import { NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import { getMyInvitations } from "@/services/invitation.service";

export const GET = withAuth(async (request, user) => {
    const result = await getMyInvitations(user.id);

    if ("error" in result) {
        return NextResponse.json(
            { error: result.error },
            { status: 400 }
        );
    }

    return NextResponse.json(result);
});
