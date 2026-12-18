import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { AI_CONFIG } from "../config";
import type { AgentContext } from "../middleware/auth-context";
import { buildAgentToolRegistry } from "../tools";
import { toolFailure, type StructuredToolPayload } from "../utils/errors";
import { hashActionArgs } from "../utils/validation";

export type PendingApprovalPayload = {
  approvalId: string;
  conversationId: string;
  toolName: string;
  actionLabel: string;
  targetSummary: string;
  expiresAt: string;
  status: string;
};

type StoredApprovalArgs = {
  rawArgs: Record<string, unknown>;
  sanitizedArgs: Record<string, unknown>;
};

export async function createOrGetPendingApproval(params: {
  ctx: AgentContext;
  threadId: string;
  interruptId: string;
  toolName: string;
  actionLabel: string;
  targetSummary: string;
  rawArgs: Record<string, unknown>;
  sanitizedArgs: Record<string, unknown>;
}): Promise<PendingApprovalPayload> {
  const existing = await prisma.aiApprovalRequest.findFirst({
    where: {
      conversationId: params.ctx.conversationId,
      userId: params.ctx.userId,
      interruptId: params.interruptId,
    },
    orderBy: [{ createdAt: "desc" }],
  });

  if (existing) {
    return {
      approvalId: existing.id,
      conversationId: existing.conversationId,
      toolName: existing.toolName,
      actionLabel: existing.actionLabel,
      targetSummary: existing.targetSummary,
      expiresAt: existing.expiresAt.toISOString(),
      status: existing.status,
    };
  }

  const argsHash = hashActionArgs(params.toolName, params.sanitizedArgs);
  const expiresAt = new Date(Date.now() + AI_CONFIG.approvalTtlMs);
  const argsJson: StoredApprovalArgs = {
    rawArgs: params.rawArgs,
    sanitizedArgs: params.sanitizedArgs,
  };

  const created = await prisma.aiApprovalRequest.create({
    data: {
      conversationId: params.ctx.conversationId,
      userId: params.ctx.userId,
      threadId: params.threadId,
      interruptId: params.interruptId,
      toolName: params.toolName,
      actionLabel: params.actionLabel,
      targetSummary: params.targetSummary,
      argsHash,
      argsJson: argsJson as unknown as Prisma.InputJsonValue,
      status: "PENDING",
      expiresAt,
    },
  });

  return {
    approvalId: created.id,
    conversationId: created.conversationId,
    toolName: created.toolName,
    actionLabel: created.actionLabel,
    targetSummary: created.targetSummary,
    expiresAt: created.expiresAt.toISOString(),
    status: created.status,
  };
}

export async function resolveAndExecuteApproval(params: {
  approvalId: string;
  userId: string;
  userName?: string | null;
  userEmail?: string | null;
  globalRole: AgentContext["globalRole"];
  conversationId?: string;
}) {
  const existing = await prisma.aiApprovalRequest.findUnique({
    where: { id: params.approvalId },
  });

  if (!existing || existing.userId !== params.userId) {
    return {
      ok: false as const,
      status: 404,
      errorMessage: "Approval request not found.",
    };
  }

  if (
    params.conversationId &&
    existing.conversationId !== params.conversationId
  ) {
    return {
      ok: false as const,
      status: 403,
      errorMessage: "Approval does not belong to this conversation.",
    };
  }

  if (existing.status !== "PENDING") {
    return {
      ok: false as const,
      status: 409,
      errorMessage: `This action has already been ${existing.status.toLowerCase()}.`,
    };
  }

  const now = new Date();
  if (existing.expiresAt <= now) {
    await prisma.aiApprovalRequest.updateMany({
      where: { id: existing.id, status: "PENDING" },
      data: { status: "EXPIRED", resolvedAt: now },
    });
    return {
      ok: false as const,
      status: 410,
      errorMessage: "This confirmation request has expired. Please ask again.",
    };
  }

  const stored = existing.argsJson as unknown as StoredApprovalArgs;
  if (!stored?.sanitizedArgs || !stored?.rawArgs) {
    return {
      ok: false as const,
      status: 400,
      errorMessage: "Malformed approval payload.",
    };
  }

  const expectedHash = hashActionArgs(existing.toolName, stored.sanitizedArgs);
  if (expectedHash !== existing.argsHash) {
    return {
      ok: false as const,
      status: 400,
      errorMessage: "Approval integrity check failed.",
    };
  }

  // Atomic single-use lock: prevents replay and duplicate execution on races
  const lock = await prisma.aiApprovalRequest.updateMany({
    where: {
      id: existing.id,
      userId: params.userId,
      status: "PENDING",
      expiresAt: { gt: now },
    },
    data: {
      status: "EXECUTED",
      resolvedAt: now,
    },
  });

  if (lock.count === 0) {
    return {
      ok: false as const,
      status: 409,
      errorMessage: "Approval was already processed concurrently.",
    };
  }

  const userProfile =
    params.userName !== undefined && params.userEmail !== undefined
      ? { name: params.userName, email: params.userEmail }
      : await prisma.user.findUnique({
          where: { id: params.userId },
          select: { name: true, email: true },
        });

  const trustedCtx: AgentContext = {
    userId: params.userId,
    userName: userProfile?.name ?? null,
    userEmail: userProfile?.email ?? null,
    globalRole: params.globalRole,
    conversationId: existing.conversationId,
  };
  const registry = buildAgentToolRegistry(trustedCtx);
  const reg = registry.byName.get(existing.toolName);

  if (!reg || !reg.requiresApproval || !reg.executeAuthorized || !reg.describeApproval) {
    await prisma.aiApprovalRequest.update({
      where: { id: existing.id },
      data: {
        status: "FAILED",
        errorMessage: "Tool is not registered for execution.",
      },
    });
    return {
      ok: false as const,
      status: 400,
      errorMessage: "Unsupported tool execution request.",
    };
  }

  // Revalidate permissions & live target DB state immediately before mutation
  const revalidated = await reg.describeApproval(stored.rawArgs, trustedCtx);
  if (!revalidated.allowed) {
    const failurePayload = toolFailure(
      revalidated.errorMessage || "Action is no longer valid.",
      "CONFLICT"
    );
    await prisma.aiApprovalRequest.update({
      where: { id: existing.id },
      data: {
        status: "FAILED",
        errorMessage: revalidated.errorMessage || "Precondition failed.",
        resultJson: failurePayload as unknown as Prisma.InputJsonValue,
      },
    });
    return {
      ok: false as const,
      status: 409,
      errorMessage:
        revalidated.errorMessage || "Action is no longer valid in current state.",
      approval: existing,
      toolResult: failurePayload,
    };
  }

  const toolResult: StructuredToolPayload = await reg.executeAuthorized(
    revalidated.sanitizedArgs ?? stored.sanitizedArgs,
    trustedCtx
  );

  await prisma.aiApprovalRequest.update({
    where: { id: existing.id },
    data: {
      status: toolResult.success ? "EXECUTED" : "FAILED",
      errorMessage: toolResult.success ? null : toolResult.message,
      resultJson: toolResult as unknown as Prisma.InputJsonValue,
    },
  });

  return {
    ok: toolResult.success,
    status: toolResult.success ? 200 : 400,
    errorMessage: toolResult.success ? undefined : toolResult.message,
    approval: existing,
    toolResult,
  };
}

export async function cancelPendingApproval(params: {
  approvalId: string;
  userId: string;
  conversationId?: string;
}) {
  const existing = await prisma.aiApprovalRequest.findUnique({
    where: { id: params.approvalId },
  });

  if (!existing || existing.userId !== params.userId) {
    return {
      ok: false as const,
      status: 404,
      errorMessage: "Approval request not found.",
    };
  }

  if (
    params.conversationId &&
    existing.conversationId !== params.conversationId
  ) {
    return {
      ok: false as const,
      status: 403,
      errorMessage: "Approval does not belong to this conversation.",
    };
  }

  const updated = await prisma.aiApprovalRequest.updateMany({
    where: {
      id: existing.id,
      userId: params.userId,
      status: "PENDING",
    },
    data: {
      status: "CANCELLED",
      resolvedAt: new Date(),
    },
  });

  if (updated.count === 0) {
    return {
      ok: false as const,
      status: 409,
      errorMessage: `Approval request was already ${existing.status.toLowerCase()}.`,
    };
  }

  return {
    ok: true as const,
    approval: existing,
  };
}
