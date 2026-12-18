import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { McpContext } from "../context";
import { hasRequiredScopes, type McpScope } from "./scopes";

export function checkToolScopes(
  ctx: McpContext,
  required: McpScope[]
): { allowed: true } | { allowed: false; message: string } {
  if (hasRequiredScopes(ctx.scopes, required)) {
    return { allowed: true };
  }
  return {
    allowed: false,
    message: `Insufficient permission scope. Required scope(s): ${required.join(", ")}.`,
  };
}

export async function getProjectMembershipForUser(
  projectId: string,
  userId: string
) {
  return prisma.projectMember.findUnique({
    where: {
      userId_projectId: { userId, projectId },
    },
    select: {
      id: true,
      role: true,
      projectId: true,
      userId: true,
    },
  });
}

export async function recordMcpMutationAudit(params: {
  ctx: McpContext;
  toolName: string;
  projectId?: string;
  ticketId?: string;
  targetResourceId?: string;
  outcome: "SUCCESS" | "DENIED" | "FAILED";
  summary: string;
}) {
  try {
    if (params.projectId) {
      await prisma.activityLog.create({
        data: {
          action: `MCP_${params.toolName.toUpperCase()}_${params.outcome}`,
          details: {
            source: "MCP",
            toolName: params.toolName,
            clientId: params.ctx.clientId,
            clientName: params.ctx.clientName,
            targetResourceId: params.targetResourceId ?? null,
            outcome: params.outcome,
            summary: params.summary,
            correlationId: params.ctx.correlationId,
          } as unknown as Prisma.InputJsonValue,
          projectId: params.projectId,
          ticketId: params.ticketId ?? null,
          userId: params.ctx.userId,
        },
      });
    }
  } catch {
    // Non-blocking audit persistence failure
  }
}
