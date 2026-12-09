
import { NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import { getAllUsers } from "@/services/admin.service";

export const GET = withAuth(async (request, user) => {
  try {
    const result = await getAllUsers(user.id);

    if ("error" in result) {
      return NextResponse.json(
        { message: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json(
      {
        message: "Users fetched successfully.",
        users: result.users,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Admin users error:", error);

    return NextResponse.json(
      { message: "Failed to fetch users." },
      { status: 500 }
    );
  }
});
