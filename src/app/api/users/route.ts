
import { NextRequest, NextResponse } from "next/server";
import { registerUser } from "@/services/user.service";

export const POST = async (request: NextRequest) => {
  try {
    // 1. Read incoming request body
    const body = await request.json();

    const { name, email, password } = body;

    // 2. Validate input
    if (
      typeof name !== "string" ||
      typeof email !== "string" ||
      typeof password !== "string" ||
      !name.trim() ||
      !email.trim() ||
      !password
    ) {
      return NextResponse.json(
        { message: "Name, email and password are required" },
        { status: 400 }
      );
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return NextResponse.json(
        { message: "Invalid email address" },
        { status: 400 }
      );
    }

    if (password.length < 8) {
      return NextResponse.json(
        { message: "Password must be at least 8 characters" },
        { status: 400 }
      );
    }

    // 3. Register user
    const { user, token } = await registerUser({
      name,
      email,
      password,
    });

    // 4. Prepare response
    const response = NextResponse.json(
      {
        message: "Registration successful",
        user,
      },
      { status: 201 }
    );

    // 5. Store JWT in HttpOnly cookie
    response.cookies.set("token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24,
    });

    return response;

  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "EMAIL_ALREADY_EXISTS"
    ) {
      return NextResponse.json(
        { message: "Email is already registered" },
        { status: 409 }
      );
    }

    console.error("Registration error:", error);

    return NextResponse.json(
      { message: "Internal server error" },
      { status: 500 }
    );
  }
};
