import { NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import { prisma } from "@/lib/prisma";
import {
  getProjectGitHubIntegration,
  provisionProjectRepository,
  updateProjectGitHubSettings,
} from "@/services/github-provisioning.service";

export const GET = withAuth(async (_request, user, context) => {
  const { projectId } = await context!.params;
  const result = await getProjectGitHubIntegration(projectId, user.id);

  if ("error" in result) {
    return NextResponse.json(
      { message: result.error },
      { status: result.status }
    );
  }

  return NextResponse.json(result, { status: 200 });
});

export const POST = withAuth(async (request, user, context) => {
  const { projectId } = await context!.params;

  const member = await prisma.projectMember.findUnique({
    where: { userId_projectId: { userId: user.id, projectId } },
  });

  if (!member || member.role !== "TEAM_LEAD") {
    return NextResponse.json(
      { message: "Only Team Leads can provision or retry repository setup." },
      { status: 403 }
    );
  }

  let requestedVisibility: "private" | "public" | undefined;
  try {
    const body = await request.json();
    if (body?.visibility === "public" || body?.visibility === "private") {
      requestedVisibility = body.visibility;
    }
  } catch {
    // Optional JSON body
  }

  const provisioning = await provisionProjectRepository({
    projectId,
    actorUserId: user.id,
    requestedVisibility,
    forceEnable: true,
  });

  const integration = await getProjectGitHubIntegration(projectId, user.id);

  const isActive =
    "repository" in provisioning &&
    provisioning.repository?.provisioningStatus === "ACTIVE";

  return NextResponse.json(
    {
      message: isActive
        ? "GitHub repository connected."
        : "GitHub repository provisioning did not complete yet.",
      provisioning,
      ...("error" in integration ? {} : integration),
    },
    { status: isActive ? 200 : 202 }
  );
});

export const PATCH = withAuth(async (request, user, context) => {
  const { projectId } = await context!.params;
  const body = await request.json();

  const result = await updateProjectGitHubSettings({
    projectId,
    actorUserId: user.id,
    githubSyncEnabled:
      typeof body.githubSyncEnabled === "boolean"
        ? body.githubSyncEnabled
        : undefined,
    defaultBranch:
      typeof body.defaultBranch === "string" ? body.defaultBranch : undefined,
    branchNamingPattern:
      typeof body.branchNamingPattern === "string"
        ? body.branchNamingPattern
        : undefined,
  });

  if ("error" in result) {
    return NextResponse.json(
      { message: result.error },
      { status: result.status }
    );
  }

  return NextResponse.json(
    {
      message: "Project GitHub settings updated.",
      ...result,
    },
    { status: 200 }
  );
});
