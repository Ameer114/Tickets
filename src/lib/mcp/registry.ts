import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { McpContext } from "./context";
import { registerAgileTools } from "./tools/agile";
import { registerGitHubTools } from "./tools/github";
import { registerProjectTools } from "./tools/projects";
import { registerTicketTools } from "./tools/tickets";

export const REGISTERED_MCP_TOOLS = [
  "list_my_projects",
  "get_project_details",
  "get_project_members",
  "get_project_dashboard",
  "get_project_activity",
  "get_my_tickets",
  "get_project_tickets",
  "get_unassigned_tickets",
  "get_ticket_details",
  "search_tickets",
  "claim_ticket",
  "release_ticket",
  "assign_ticket",
  "update_ticket_status",
  "update_ticket_priority",
  "add_ticket_comment",
  "get_project_backlog",
  "get_kanban_board",
  "get_workflow_statuses",
  "get_allowed_transitions",
  "get_repository_details",
  "get_repository_activity",
  "get_ticket_branches",
  "get_pull_requests",
  "get_ticket_development_activity",
] as const;

export function registerAllMcpTools(server: McpServer, ctx: McpContext) {
  registerProjectTools(server, ctx);
  registerTicketTools(server, ctx);
  registerAgileTools(server, ctx);
  registerGitHubTools(server, ctx);
}
