# Remote MCP Server & OAuth 2.1 Setup Guide

This document describes the Remote Model Context Protocol (MCP) integration built into the project management platform (`D:\jira`). External AI clients—such as Claude.ai—can authenticate as individual workspace users over **OAuth 2.1 + PKCE (`S256`)** and interact with authorized projects, tickets, Kanban boards, and GitHub workflows over **Streamable HTTP**.

---

## 1. MCP Architecture

```text
Claude.ai / External MCP Client
        |
        |  Streamable HTTP (POST /api/mcp) + OAuth 2.1 Bearer Token
        v
Next.js Route Handler (/api/mcp)
        |
        +--> Host & Origin Validation
        +--> Bearer Access Token Validation (SHA-256 opaque hash lookup)
        +--> Stateless Per-Request McpServer + WebStandardStreamableHTTPServerTransport
        +--> Scope + Project Role / Membership Enforcement
        v
Existing Services (project.service, ticket.service, comment.service, github-provisioning.service)
        |
        v
Prisma Client -> Neon PostgreSQL
```

- **Stateless Isolation:** A fresh `McpServer` and stateless `WebStandardStreamableHTTPServerTransport` (`sessionIdGenerator: undefined`, `enableJsonResponse: true`) is created and closed per HTTP request. No mutable global identity or session state is shared across users.
- **Service Reuse:** Tools call existing domain services directly and never bypass project membership, Team Lead, Teacher, or Developer rules.

---

## 2. OAuth 2.1 Authorization Architecture

1. Client connects to `/api/mcp` without a token and receives HTTP `401 Unauthorized` with:
   `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource", error="invalid_token"`
2. Client fetches **Protected Resource Metadata** (`/.well-known/oauth-protected-resource` or `/.well-known/oauth-protected-resource/api/mcp`) pointing to `authorization_servers`.
3. Client fetches **Authorization Server Metadata** (`/.well-known/oauth-authorization-server`).
4. Client identifies itself via either:
   - **Client ID Metadata Document (CIMD):** HTTPS URL `client_id` fetched & verified safely (SSRF-guarded).
   - **Dynamic Client Registration (DCR):** `POST /api/oauth/register` returning a generated `client_id` (and `client_secret` for confidential auth methods) with strict HTTPS/localhost `redirect_uris`.
5. Browser opens `/api/oauth/authorize` with `response_type=code`, `code_challenge`, `code_challenge_method=S256`, `redirect_uri`, `scope`, optional `resource` (RFC 8707), and `state`.
6. Unauthenticated users redirect safely to `/login?returnTo=/oauth/consent?...` and sign in using the existing HTTP-only cookie login flow.
7. Authenticated users review the consent screen at `/oauth/consent` and explicitly click **Allow access** or **Deny access**.
8. Approved authorization issues a single-use, 5-minute code bound to `(clientId, userId, redirectUri, codeChallenge, scopes, resource)`.
9. Client exchanges the code + PKCE `code_verifier` at `POST /api/oauth/token` for an opaque **1-hour Access Token** and **30-day Rotating Refresh Token** (both stored hashed with SHA-256).
10. Refresh token reuse triggers automatic family-wide token revocation.

---

## 3. Environment Variables

Add to `.env.local` (never commit `.env` or `.env.local`):

```dotenv
MCP_ENABLED=true
MCP_SERVER_NAME=TrackFlow Project Management MCP
# Required when testing remote clients over a public HTTPS tunnel or production domain:
MCP_SERVER_URL=https://YOUR-TUNNEL-DOMAIN/api/mcp
OAUTH_ISSUER_URL=https://YOUR-TUNNEL-DOMAIN
MCP_TRUSTED_PROXY_HOST=YOUR-TUNNEL-DOMAIN
```

When neither `MCP_SERVER_URL` nor `OAUTH_ISSUER_URL` is set, metadata and authorization URLs default safely to `http://localhost:3000`. Arbitrary `X-Forwarded-Host` headers are never trusted unless `MCP_TRUSTED_PROXY_HOST` explicitly matches.

---

## 4. Database Migration Instructions

Additive migration `20261210093000_mcp_oauth_2_1` creates `OAuthClient`, `OAuthAuthorizationCode`, `OAuthAccessToken`, `OAuthRefreshToken`, and `OAuthConsent` without touching any existing tables or records:

```powershell
$env:PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK="1"
npx prisma migrate deploy --config prisma7.config.ts
npx prisma generate --config prisma7.config.ts
```

---

## 5. Endpoint Reference

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/api/mcp` | `POST`, `OPTIONS` | Streamable HTTP MCP transport (requires Bearer access token) |
| `/.well-known/oauth-protected-resource` | `GET` | RFC 9728 Protected Resource Metadata |
| `/.well-known/oauth-protected-resource/api/mcp` | `GET` | RFC 9728 sub-path Protected Resource Metadata |
| `/.well-known/oauth-authorization-server` | `GET` | RFC 8414 Authorization Server Metadata |
| `/api/oauth/register` | `POST` | RFC 7591 Dynamic Client Registration |
| `/api/oauth/authorize` | `GET`, `POST` | OAuth 2.1 authorization entry & consent submission |
| `/oauth/consent` | Page | Interactive consent UI (`Allow access` / `Deny access`) |
| `/api/oauth/token` | `POST` | `authorization_code` + `refresh_token` exchange |
| `/api/oauth/revoke` | `POST` | RFC 7009 token revocation |
| `/api/oauth/clients` | `GET`, `DELETE` | List / revoke user's connected MCP apps |

---

## 6. Scopes & Authorization Matrix

| Scope | Description |
| --- | --- |
| `projects:read` | Read accessible projects, dashboards, and activity logs |
| `tickets:read` | Read, search, and inspect tickets, backlogs, boards, and allowed transitions |
| `members:read` | View project members, roles (`DEVELOPER`, `TEAM_LEAD`, `TEACHER`), and workloads |
| `sprints:read` | View project backlog, Kanban columns, and workflow statuses |
| `github:read` | View linked GitHub repositories, ticket branches, commits, and pull requests |
| `tickets:write` | Claim, release, update ticket status/priority |
| `comments:write` | Add comments to tickets |
| `assignments:write` | Assign/reassign tickets (also requires `TEAM_LEAD` project role + `confirm: true`) |
| `offline_access` | Issue rotating refresh tokens |

Both the OAuth token scope **and** the user's backend project membership/role checks must succeed. An OAuth scope never bypasses RBAC, and Platform Admin operations are never exposed over MCP scopes.

---

## 7. Available MCP Tools

- **Projects:** `list_my_projects`, `get_project_details`, `get_project_members`, `get_project_dashboard`, `get_project_activity`
- **Tickets:** `get_my_tickets`, `get_project_tickets`, `get_unassigned_tickets`, `get_ticket_details`, `search_tickets`, `claim_ticket`, `release_ticket`, `assign_ticket`, `update_ticket_status`, `update_ticket_priority`, `add_ticket_comment`
- **Agile & Workflow:** `get_project_backlog`, `get_kanban_board`, `get_workflow_statuses`, `get_allowed_transitions`
  *(Note: Standalone `Sprint` entities do not exist in `prisma/schema.prisma`, so sprint-specific tools are intentionally omitted rather than stubbed.)*
- **GitHub:** `get_repository_details`, `get_repository_activity`, `get_ticket_branches`, `get_pull_requests`, `get_ticket_development_activity`

### Example Input & Output (`claim_ticket`)

Input:
```json
{
  "ticketIdentifier": "BV-12"
}
```

Output:
```json
{
  "success": true,
  "message": "Successfully claimed BV-12.",
  "data": {
    "ticket": {
      "id": "...",
      "key": "BV-12",
      "title": "Implement User Authentication",
      "assigneeId": "..."
    },
    "githubPermission": { "status": "ACTIVE" }
  }
}
```

---

## 8. Local Verification & Cloudflare Tunnel Setup

### Step A — Verify Locally Before Connecting Claude

```powershell
# 1. Start the local Next.js app
npm run dev

# 2. Verify discovery metadata returns 200 OK
curl http://localhost:3000/.well-known/oauth-protected-resource
curl http://localhost:3000/.well-known/oauth-authorization-server

# 3. Verify unauthenticated MCP call returns HTTP 401 with WWW-Authenticate challenge
curl -i -X POST http://localhost:3000/api/mcp -H "Content-Type: application/json" -d "{}"
```

### Step B — Expose HTTPS Tunnel for Claude.ai Testing (Windows)

1. Install `cloudflared` (or `winget install Cloudflare.cloudflared`).
2. Start a temporary quick tunnel pointing to port `3000`:
   ```powershell
   cloudflared tunnel --url http://localhost:3000
   ```
3. Copy the HTTPS domain printed by `cloudflared` (e.g., `https://example-words.trycloudflare.com`).
4. Update `.env.local` with that exact domain and restart `npm run dev`:
   ```dotenv
   MCP_SERVER_URL=https://example-words.trycloudflare.com/api/mcp
   OAUTH_ISSUER_URL=https://example-words.trycloudflare.com
   MCP_TRUSTED_PROXY_HOST=example-words.trycloudflare.com
   ```
5. Verify remote metadata matches the tunnel domain:
   ```powershell
   curl https://example-words.trycloudflare.com/.well-known/oauth-authorization-server
   ```
6. In **Claude.ai → Settings → Connectors → Add Custom Connector**:
   - Enter the remote MCP Server URL: `https://example-words.trycloudflare.com/api/mcp`
   - Click **Connect**, sign in with your application account, and click **Allow access** on `/oauth/consent`.
7. If you restart a temporary tunnel and get a new domain, update `MCP_SERVER_URL`, `OAUTH_ISSUER_URL`, `MCP_TRUSTED_PROXY_HOST`, restart Next.js, and re-add the connector URL in Claude.ai.

---

## 9. Token Revocation & Security

- Users can disconnect any authorized client anytime in **Settings → Connected Apps**, which revokes that user's `OAuthConsent`, `OAuthAccessToken`, and `OAuthRefreshToken` rows without affecting any other users.
- Client secrets, authorization codes, access tokens, and refresh tokens are never logged and are persisted only as SHA-256 hashes.
- Replay of consumed authorization codes or rotated refresh tokens triggers automatic token family revocation.

---

## 10. Troubleshooting & Production Checklist

- **401 Challenge Fails Discovery:** Confirm `OAUTH_ISSUER_URL` and `MCP_SERVER_URL` match your HTTPS domain with no trailing slash mismatch.
- **`redirect_uri` mismatch error:** Ensure the OAuth client did not change callback URLs outside its CIMD document or DCR registration.
- **406 Not Acceptable from `/api/mcp`:** MCP Streamable HTTP POST clients must send `Accept: application/json, text/event-stream` and `Content-Type: application/json`.
- **Production Checklist:**
  - Set canonical `MCP_SERVER_URL` and `OAUTH_ISSUER_URL` to your `https://` production origin.
  - Set `NODE_ENV=production` so `token` cookies enforce `Secure`.
  - Keep `JWT_SECRET` and database credentials exclusively in deployment secrets.
