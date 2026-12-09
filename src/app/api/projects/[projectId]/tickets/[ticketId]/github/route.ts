import { NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import { prisma } from "@/lib/prisma";
import {
  getTicketGitHubIntegration,
  provisionTicketBranch,
  syncTicketBranchPermissions,
} from "@/services/github-provisioning.service";

export const GET = withAuth(async (_request, user, context) => {
  const { projectId, ticketId } = await context!.params;
  const result = await getTicketGitHubIntegration(projectId, ticketId, user.id);

  if ("error" in result) {
    return NextResponse.json(
      { message: result.error },
      { status: result.status }
    );
  }

  return NextResponse.json(result, { status: 200 });
});

export const POST = withAuth(async (request, user, context) => {
  const { projectId, ticketId } = await context!.params;

  let enableBranch = false;
  try {
    const body = await request.json();
    if (body?.enableBranch === true) enableBranch = true;
  } catch {
    // optional JSON body
  }

  const [member, ticket] = await Promise.all([
    prisma.projectMember.findUnique({
      where: { userId_projectId: { userId: user.id, projectId } },
    }),
    prisma.ticket.findFirst({
      where: { id: ticketId, projectId },
      select: { id: true, assigneeId: true },
    }),
  ]);

  if (!member || !ticket) {
    return NextResponse.json(
      { message: "Ticket not found or access denied." },
      { status: !member ? 403 : 404 }
    );
  }

  const canRetry =
    member.role === "TEAM_LEAD" ||
    member.role === "TEACHER" ||
    ticket.assigneeId === user.id;

  if (!canRetry) {
    return NextResponse.json(
      {
        message:
          "Only Team Leads, Teachers, or the assigned developer can retry GitHub provisioning for this ticket.",
      },
      { status: 403 }
    );
  }

  const branchResult = await provisionTicketBranch({
    projectId,
    ticketId,
    actorUserId: user.id,
    forceEnable: enableBranch,
  });

  let permissionResult: unknown = null;
  if (ticket.assigneeId) {
    permissionResult = await syncTicketBranchPermissions({
      projectId,
      ticketId,
      previousAssigneeId: ticket.assigneeId,
      newAssigneeId: ticket.assigneeId,
      actorUserId: user.id,
    });
  }

  const refreshed = await getTicketGitHubIntegration(
    projectId,
    ticketId,
    user.id
  );

  return NextResponse.json(
    {
      message: "GitHub synchronization executed.",
      branchResult,
      permissionResult,
      ...("error" in refreshed ? {} : refreshed),
    },
    { status: 200 }
  );
});
