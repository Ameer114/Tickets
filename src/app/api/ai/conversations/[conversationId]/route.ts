import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
  deleteUserConversation,
  getUserConversation,
} from "@/ai/services/conversation.service";

export const GET = withAuth(async (_request: NextRequest, user, context) => {
  const { conversationId } = await context!.params;
  const conversation = await getUserConversation(conversationId, user.id);
  if (!conversation) {
    return NextResponse.json(
      { message: "Conversation not found." },
      { status: 404 }
    );
  }
  return NextResponse.json({ conversation }, { status: 200 });
});

export const DELETE = withAuth(
  async (_request: NextRequest, user, context) => {
    const { conversationId } = await context!.params;
    const deleted = await deleteUserConversation(conversationId, user.id);
    if (!deleted) {
      return NextResponse.json(
        { message: "Conversation not found." },
        { status: 404 }
      );
    }
    return NextResponse.json(
      { success: true, message: "Conversation deleted." },
      { status: 200 }
    );
  }
);
