import { NextResponse } from "next/server";
import { withAuth } from "@/middlewares/withAuth";
import { sendTeacherStudentWarning } from "@/services/analytics.service";

export const POST = withAuth(async (request, user) => {
  try {
    const body = await request.json();
    const projectId =
      typeof body?.projectId === "string" ? body.projectId : "";
    const targetUserId =
      typeof body?.targetUserId === "string" ? body.targetUserId : "";
    const ticketId =
      typeof body?.ticketId === "string" && body.ticketId.trim()
        ? body.ticketId.trim()
        : null;
    const severity =
      body?.severity === "NOTICE" || body?.severity === "URGENT"
        ? body.severity
        : "WARNING";
    const message = typeof body?.message === "string" ? body.message : "";

    if (!projectId || !targetUserId) {
      return NextResponse.json(
        { message: "Project ID and student user ID are required." },
        { status: 400 }
      );
    }

    const result = await sendTeacherStudentWarning({
      teacherUserId: user.id,
      projectId,
      targetUserId,
      ticketId,
      severity,
      message,
    });

    if ("error" in result) {
      return NextResponse.json(
        { message: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    console.error("Send teacher warning error:", error);
    return NextResponse.json(
      { message: "Failed to send warning to student." },
      { status: 500 }
    );
  }
});
