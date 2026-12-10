import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withAuth } from "@/middlewares/withAuth";
import { approveAgentAction } from "@/ai/agent";
import { buildTrustedAgentContext } from "@/ai/middleware/auth-context";
import { approvalActionSchema } from "@/ai/utils/validation";

export const POST = withAuth(async (request: NextRequest, user) => {
  const raw = await request.json().catch(() => null);
  const parsed = approvalActionSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { message: parsed.error.issues.map((i) => i.message).join("; ") },
      { status: 400 }
    );
  }

  const approval = await prisma.aiApprovalRequest.findFirst({
    where: {
      id: parsed.data.approvalId,
      userId: user.id,
      ...(parsed.data.conversationId
        ? { conversationId: parsed.data.conversationId }
        : {}),
    },
    select: { id: true, conversationId: true },
  });

  if (!approval) {
    return NextResponse.json(
      { message: "Approval request not found." },
      { status: 404 }
    );
  }

  const ctx = await buildTrustedAgentContext({
    user,
    conversationId: approval.conversationId,
  });
  if (!ctx) {
    return NextResponse.json(
      { message: "Conversation access denied." },
      { status: 403 }
    );
  }

  const result = await approveAgentAction(ctx, approval.id);
  return NextResponse.json(result, { status: result.status });
});
