
import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/services/auth.service";

export const GET = async (request: NextRequest) => {
  try {
    // Read JWT from cookie
    const token = request.cookies.get("token")?.value;

    if (!token) {
      return NextResponse.json(
        { message: "Authentication required" },
        { status: 401 }
      );
    }

    // Identify the authenticated user
    const user = await getAuthenticatedUser(token);

    if (!user) {
      return NextResponse.json(
        { message: "Invalid or expired session" },
        { status: 401 }
      );
    }

    return NextResponse.json({
      message: "User fetched successfully",
      user,
    });

  } catch (error) {
    console.error("Get current user error:", error);

    return NextResponse.json(
      { message: "Internal server error" },
      { status: 500 }
    );
  }
};
