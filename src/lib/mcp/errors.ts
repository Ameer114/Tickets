import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

export function mcpToolSuccess(
  message: string,
  data?: Record<string, unknown>
): CallToolResult {
  const payload = {
    success: true,
    message,
    ...(data ? { data } : {}),
  };

  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(payload, null, 2),
      },
    ],
    structuredContent: payload,
  };
}

export function mcpToolError(
  message?: string | null,
  code = "FORBIDDEN"
): CallToolResult {
  const safeMessage = message?.trim() || "The requested operation failed.";
  const payload = {
    success: false,
    errorCode: code,
    message: safeMessage,
  };

  return {
    isError: true,
    content: [
      {
        type: "text",
        text: JSON.stringify(payload, null, 2),
      },
    ],
    structuredContent: payload,
  };
}
