import type { StructuredToolInterface } from "@langchain/core/tools";
import type { AgentContext } from "../middleware/auth-context";
import { buildCommentTools } from "./comment.tools";
import { buildGitHubTools } from "./github.tools";
import { buildMemberTools } from "./member.tools";
import { buildNotificationTools } from "./notification.tools";
import { buildProjectTools } from "./project.tools";
import { buildTicketTools } from "./ticket.tools";
import type { AgentToolRegistration } from "./types";
import { buildWorkloadTools } from "./workload.tools";

export type AgentToolRegistry = {
  registrations: AgentToolRegistration[];
  byName: Map<string, AgentToolRegistration>;
  langchainTools: StructuredToolInterface[];
};

export function buildAgentToolRegistry(ctx: AgentContext): AgentToolRegistry {
  const registrations: AgentToolRegistration[] = [
    ...buildProjectTools(ctx),
    ...buildTicketTools(ctx),
    ...buildMemberTools(ctx),
    ...buildWorkloadTools(ctx),
    ...buildCommentTools(ctx),
    ...buildNotificationTools(ctx),
    ...buildGitHubTools(ctx),
  ];

  const byName = new Map<string, AgentToolRegistration>();
  for (const reg of registrations) {
    byName.set(reg.tool.name, reg);
  }

  return {
    registrations,
    byName,
    langchainTools: registrations.map((r) => r.tool),
  };
}
