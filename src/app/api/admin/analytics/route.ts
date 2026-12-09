import { NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import { getPlatformAdminAnalytics } from "@/services/analytics.service";

export const GET = withAuth(async (_request, user) => {
  const result = await getPlatformAdminAnalytics(user.id);
  if ("error" in result) {
    return NextResponse.json(
      { message: result.error },
      { status: result.status }
    );
  }
  return NextResponse.json(result, { status: 200 });
});
