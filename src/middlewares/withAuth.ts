
import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/services/auth.service";

type AuthenticatedUser = NonNullable<
  Awaited<ReturnType<typeof getAuthenticatedUser>>
>;

type RouteContext = {
  params: Promise<Record<string, string>>;
};

type AuthenticatedHandler = (
    request: NextRequest,
    user: AuthenticatedUser,
    context?: RouteContext
) => Promise<NextResponse>;

export const withAuth = (handler: AuthenticatedHandler) => {
    return async (request: NextRequest, 
        context?: RouteContext) => {
        try {
            // 1. Read JWT from the HTTP-only cookie
            const token = request.cookies.get("token")?.value;

            if (!token) {
                return NextResponse.json(
                    { message: "Authentication required" },
                    { status: 401 }
                );
            }

            // 2. Verify token and retrieve the user
            const user = await getAuthenticatedUser(token);

            if (!user) {
                return NextResponse.json(
                    { message: "Invalid or expired session" },
                    { status: 401 }
                );
            }

            // 3. Execute the actual API handler
            return await handler(request, user, context);

        } catch (error) {
            console.error("Authentication error:", error);

            return NextResponse.json(
                { message: "Internal server error" },
                { status: 500 }
            );
        }
    };
};
