export type ToolCardType =
  | "projects"
  | "project_detail"
  | "tickets"
  | "ticket_detail"
  | "workloads"
  | "members"
  | "comments"
  | "activities"
  | "notifications"
  | "github_repo"
  | "github_ticket"
  | "github_connection"
  | "approval_required"
  | "mutation_result";

export type StructuredToolPayload = {
  success: boolean;
  message: string;
  data?: unknown;
  cardType?: ToolCardType;
  errorCode?:
    | "UNAUTHORIZED"
    | "FORBIDDEN"
    | "NOT_FOUND"
    | "VALIDATION_ERROR"
    | "CONFLICT"
    | "EXTERNAL_ERROR"
    | "RATE_LIMITED"
    | "INTERNAL_ERROR";
};

export function toolSuccess(
  message: string,
  data?: unknown,
  cardType?: ToolCardType
): StructuredToolPayload {
  return {
    success: true,
    message,
    data,
    cardType,
  };
}

export function toolFailure(
  message: string,
  errorCode: StructuredToolPayload["errorCode"] = "INTERNAL_ERROR",
  data?: unknown
): StructuredToolPayload {
  return {
    success: false,
    message,
    errorCode,
    data,
  };
}

export function classifyGroqError(err: unknown): {
  status: number;
  message: string;
} {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (lower.includes("429") || lower.includes("rate limit")) {
    return {
      status: 429,
      message:
        "Groq API rate limit reached. Please wait a few seconds and retry your request.",
    };
  }
  if (lower.includes("401") || lower.includes("invalid api key")) {
    return {
      status: 503,
      message:
        "AI service authentication failed. Check the server's GROQ_API_KEY configuration.",
    };
  }
  if (lower.includes("groq_api_key")) {
    return {
      status: 503,
      message:
        "GROQ_API_KEY is not configured on this server yet.",
    };
  }
  if (lower.includes("timeout") || lower.includes("503") || lower.includes("502")) {
    return {
      status: 503,
      message:
        "The AI model provider is temporarily unavailable. Please try again shortly.",
    };
  }
  return {
    status: 500,
    message: raw || "An unexpected error occurred while processing the AI request.",
  };
}
