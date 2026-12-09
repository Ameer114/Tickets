
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import { updateGlobalRole } from "@/services/admin.service";

type Context = {
  params: Promise<{
    userId: string;
  }>;
};

export const PATCH = withAuth(
  async (request: NextRequest, user, context) => {
    try {
      const { userId } = await context!.params;

      const body = await request.json();

      const allowedRoles = [
        "USER",
        "TEACHER",
        "PLATFORM_ADMIN",
      ];

      if (!allowedRoles.includes(body.globalRole)) {
        return NextResponse.json(
          { message: "Invalid global role." },
          { status: 400 }
        );
      }

      const result = await updateGlobalRole(
        user.id,
        userId,
        body.globalRole
      );

      if ("error" in result) {
        return NextResponse.json(
          { message: result.error },
          { status: result.status }
        );
      }

      return NextResponse.json(result, { status: 200 });
    } catch (error) {
      console.error("Update global role error:", error);

      return NextResponse.json(
        { message: "Failed to update user role." },
        { status: 500 }
      );
    }
  }
);
