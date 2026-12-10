import type { StructuredToolInterface } from "@langchain/core/tools";
import type { AgentContext } from "../middleware/auth-context";
import type { StructuredToolPayload } from "../utils/errors";

export type ApprovalDescription = {
  allowed: boolean;
  errorMessage?: string;
  actionLabel: string;
  targetSummary: string;
  sanitizedArgs?: Record<string, unknown>;
};

export type AgentToolRegistration = {
  tool: StructuredToolInterface;
  requiresApproval: boolean;
  describeApproval?: (
    rawArgs: Record<string, unknown>,
    ctx: AgentContext
  ) => Promise<ApprovalDescription>;
  executeAuthorized?: (
    sanitizedArgs: Record<string, unknown>,
    ctx: AgentContext
  ) => Promise<StructuredToolPayload>;
};
