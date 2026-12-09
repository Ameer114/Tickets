
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
    deleteLabel,
    updateLabel,
} from "@/services/label.service";

type Context = {
    params: Promise<{
        projectId: string;
        labelId: string;
    }>;
};

export const PATCH = withAuth(
    async (request: NextRequest, user, context) => {
        const { projectId, labelId } =
            await (context as Context).params;

        const body = await request.json();

        const result = await updateLabel(
            projectId,
            labelId,
            user.id,
            body
        );

        if ("error" in result) {
            return NextResponse.json(
                { message: result.error },
                { status: 400 }
            );
        }

        return NextResponse.json(
            {
                message: "Label updated successfully.",
                label: result.label,
            },
            { status: 200 }
        );
    }
);

export const DELETE = withAuth(
    async (request: NextRequest, user, context) => {
        const { projectId, labelId } =
            await (context as Context).params;

        const result = await deleteLabel(
            projectId,
            labelId,
            user.id
        );

        if ("error" in result) {
            return NextResponse.json(
                { message: result.error },
                { status: 403 }
            );
        }

        return NextResponse.json(result, { status: 200 });
    }
);
