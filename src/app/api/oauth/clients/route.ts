import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withAuth } from "@/middlewares/withAuth";
import { getMcpResourceUrl } from "@/lib/oauth/config";
import { revokeConnectedAppForUser } from "@/lib/oauth/revocation";
import { listUserConnectedApps } from "@/lib/oauth/storage";

export const GET = withAuth(async (request: NextRequest, user) => {
  const apps = await listUserConnectedApps(user.id);
  return NextResponse.json(
    {
      apps,
      mcpEndpoint: getMcpResourceUrl(request),
    },
    { status: 200 }
  );
});

const revokeClientSchema = z.object({
  clientId: z.string().min(1),
});

export const DELETE = withAuth(async (request: NextRequest, user) => {
  const body = await request.json().catch(() => null);
  const parsed = revokeClientSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { message: "Valid clientId is required." },
      { status: 400 }
    );
  }

  const res = await revokeConnectedAppForUser({
    userId: user.id,
    clientId: parsed.data.clientId,
  });

  if (!res.revoked) {
    return NextResponse.json(
      { message: "Connected application not found or already revoked." },
      { status: 404 }
    );
  }

  return NextResponse.json(
    {
      success: true,
      message: "Access revoked for this application.",
      ...res,
    },
    { status: 200 }
  );
});
