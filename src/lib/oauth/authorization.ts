import {
  ALL_MCP_SCOPES,
  MCP_SCOPE_DEFINITIONS,
  parseAndValidateScopes,
  type McpScope,
} from "../mcp/security/scopes";
import { isValidRedirectUri, resolveOAuthClient } from "./clients";
import { matchesConfiguredResource } from "./config";
import { isValidPkceChallenge } from "./pkce";

export type ValidatedAuthorizationRequest = {
  ok: true;
  client: NonNullable<Awaited<ReturnType<typeof resolveOAuthClient>>>;
  redirectUri: string;
  codeChallenge: string;
  codeChallengeMethod: "S256";
  scopes: McpScope[];
  scopeDetails: Array<{ scope: McpScope; description: string }>;
  resource: string | null;
  state: string | null;
};

export type InvalidAuthorizationRequest = {
  ok: false;
  error: string;
  errorDescription: string;
  safeRedirectUri?: string;
  state?: string | null;
};

export async function validateAuthorizationRequestParams(
  input: {
    responseType?: string | null;
    clientId?: string | null;
    redirectUri?: string | null;
    codeChallenge?: string | null;
    codeChallengeMethod?: string | null;
    scope?: string | null;
    resource?: string | null;
    state?: string | null;
  },
  request?: Request
): Promise<ValidatedAuthorizationRequest | InvalidAuthorizationRequest> {
  const clientId = input.clientId?.trim() ?? "";
  const redirectUri = input.redirectUri?.trim() ?? "";
  const state = input.state ?? null;

  if (!clientId) {
    return {
      ok: false,
      error: "invalid_request",
      errorDescription: "client_id is required.",
    };
  }

  const client = await resolveOAuthClient(clientId);
  if (!client) {
    return {
      ok: false,
      error: "invalid_client",
      errorDescription: "Unknown or invalid OAuth client.",
    };
  }

  if (!redirectUri || !isValidRedirectUri(redirectUri)) {
    return {
      ok: false,
      error: "invalid_request",
      errorDescription: "redirect_uri is missing or malformed.",
    };
  }

  // Exact match against registered/CIMD redirect_uris — prevents open redirects
  if (!client.redirectUris.includes(redirectUri)) {
    return {
      ok: false,
      error: "invalid_request",
      errorDescription:
        "redirect_uri does not match registered redirect URIs for this client.",
    };
  }

  // Now redirectUri is verified to belong to this client.
  if (input.responseType !== "code") {
    return {
      ok: false,
      error: "unsupported_response_type",
      errorDescription: "Only response_type=code is supported.",
      safeRedirectUri: redirectUri,
      state,
    };
  }

  if (input.codeChallengeMethod !== "S256") {
    return {
      ok: false,
      error: "invalid_request",
      errorDescription:
        "OAuth 2.1 requires PKCE with code_challenge_method=S256.",
      safeRedirectUri: redirectUri,
      state,
    };
  }

  if (!input.codeChallenge || !isValidPkceChallenge(input.codeChallenge)) {
    return {
      ok: false,
      error: "invalid_request",
      errorDescription: "Valid S256 code_challenge is required.",
      safeRedirectUri: redirectUri,
      state,
    };
  }

  const parsedScopes = parseAndValidateScopes(input.scope);
  if (!parsedScopes.valid) {
    return {
      ok: false,
      error: "invalid_scope",
      errorDescription: `Unsupported scope(s): ${parsedScopes.invalidScopes.join(", ")}`,
      safeRedirectUri: redirectUri,
      state,
    };
  }

  const clientAllowedSet = new Set(
    client.scopes.length > 0 ? client.scopes : ALL_MCP_SCOPES
  );
  const disallowedByClient = parsedScopes.scopes.filter(
    (s) => !clientAllowedSet.has(s)
  );
  if (disallowedByClient.length > 0) {
    return {
      ok: false,
      error: "invalid_scope",
      errorDescription: `Client is not registered for scope(s): ${disallowedByClient.join(", ")}`,
      safeRedirectUri: redirectUri,
      state,
    };
  }

  if (input.resource && !matchesConfiguredResource(input.resource, request)) {
    return {
      ok: false,
      error: "invalid_target",
      errorDescription:
        "Requested resource indicator does not match this MCP server.",
      safeRedirectUri: redirectUri,
      state,
    };
  }

  return {
    ok: true,
    client,
    redirectUri,
    codeChallenge: input.codeChallenge,
    codeChallengeMethod: "S256",
    scopes: parsedScopes.scopes,
    scopeDetails: parsedScopes.scopes.map((s) => ({
      scope: s,
      description: MCP_SCOPE_DEFINITIONS[s],
    })),
    resource: input.resource?.trim() || null,
    state,
  };
}
