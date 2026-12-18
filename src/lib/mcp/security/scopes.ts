export const MCP_SCOPE_DEFINITIONS = {
  "projects:read":
    "View projects you belong to, project details, features, and activity logs.",
  "tickets:read":
    "View tickets, search issues, inspect comments, backlogs, boards, and allowed transitions.",
  "members:read":
    "View project team members, project roles, and active developer workloads.",
  "sprints:read":
    "View project backlog, Kanban board columns, and workflow statuses.",
  "github:read":
    "View linked GitHub repositories, ticket branches, commits, and pull requests.",
  "tickets:write":
    "Claim unassigned tickets, release tickets, and update ticket status or priority.",
  "comments:write":
    "Post comments on tickets in projects where you have permission.",
  "assignments:write":
    "Assign tickets to project members (Team Lead permission required).",
  "sprints:write":
    "Update backlog and board workflow status transitions.",
  offline_access:
    "Stay connected across sessions using rotating refresh tokens.",
} as const;

export type McpScope = keyof typeof MCP_SCOPE_DEFINITIONS;

export const DEFAULT_MCP_SCOPES: McpScope[] = [
  "projects:read",
  "tickets:read",
  "members:read",
  "sprints:read",
  "github:read",
];

export const ALL_MCP_SCOPES = Object.keys(MCP_SCOPE_DEFINITIONS) as McpScope[];

export function isSupportedScope(scope: string): scope is McpScope {
  return Object.prototype.hasOwnProperty.call(MCP_SCOPE_DEFINITIONS, scope);
}

export function parseAndValidateScopes(scopeParam?: string | null): {
  valid: boolean;
  scopes: McpScope[];
  invalidScopes: string[];
} {
  if (!scopeParam || !scopeParam.trim()) {
    return { valid: true, scopes: [...DEFAULT_MCP_SCOPES], invalidScopes: [] };
  }

  const tokens = Array.from(
    new Set(
      scopeParam
        .trim()
        .split(/\s+/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );

  const invalid = tokens.filter((t) => !isSupportedScope(t));
  if (invalid.length > 0) {
    return { valid: false, scopes: [], invalidScopes: invalid };
  }

  return { valid: true, scopes: tokens as McpScope[], invalidScopes: [] };
}

export function hasRequiredScopes(
  granted: string[],
  required: McpScope[]
): boolean {
  const grantedSet = new Set(granted);
  return required.every((s) => grantedSet.has(s));
}
