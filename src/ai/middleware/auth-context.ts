import { NextRequest } from "next/server";
import { getAuthenticatedUser } from "@/services/auth.service";
import { prisma } from "@/lib/prisma";

export type AgentContext = {
  userId: string;
  userName: string | null;
  userEmail: string | null;
  globalRole: "USER" | "TEACHER" | "PLATFORM_ADMIN";
  conversationId: string;
};

export async function authenticateAgentUser(request: NextRequest) {
  const token = request.cookies.get("token")?.value;
  if (!token) {
    return null;
  }
  return getAuthenticatedUser(token);
}

export async function buildTrustedAgentContext(params: {
  user: NonNullable<Awaited<ReturnType<typeof getAuthenticatedUser>>>;
  conversationId: string;
}): Promise<AgentContext | null> {
  const conversation = await prisma.aiConversation.findFirst({
    where: {
      id: params.conversationId,
      userId: params.user.id,
    },
    select: { id: true },
  });

  if (!conversation) {
    return null;
  }

  return {
    userId: params.user.id,
    userName: params.user.name,
    userEmail: params.user.email,
    globalRole: params.user.globalRole,
    conversationId: conversation.id,
  };
}
