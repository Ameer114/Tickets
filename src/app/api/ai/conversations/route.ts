import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import {
  createConversation,
  listUserConversations,
} from "@/ai/services/conversation.service";
import { createConversationSchema } from "@/ai/utils/validation";

export const GET = withAuth(async (_request: NextRequest, user) => {
  const conversations = await listUserConversations(user.id);
  return NextResponse.json({ conversations }, { status: 200 });
});

export const POST = withAuth(async (request: NextRequest, user) => {
  const raw = await request.json().catch(() => ({}));
  const parsed = createConversationSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { message: parsed.error.issues.map((i) => i.message).join("; ") },
      { status: 400 }
    );
  }

  const conversation = await createConversation(user.id, parsed.data.title);
  return NextResponse.json({ conversation }, { status: 201 });
});
