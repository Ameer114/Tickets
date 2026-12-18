import { ALL_MCP_SCOPES } from "../mcp/security/scopes";
import {
  getMcpResourceUrl,
  getMcpServerName,
  getOAuthIssuer,
  resolvePublicOrigin,
} from "./config";

export function buildProtectedResourceMetadata(request?: Request) {
  const issuer = getOAuthIssuer(request);
  const resource = getMcpResourceUrl(request);

  return {
    resource,
    authorization_servers: [issuer],
    scopes_supported: [...ALL_MCP_SCOPES],
    bearer_methods_supported: ["header"],
    resource_name: getMcpServerName(),
  };
}

export function buildAuthorizationServerMetadata(request?: Request) {
  const origin = resolvePublicOrigin(request);

  return {
    issuer: origin,
    authorization_endpoint: `${origin}/api/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    revocation_endpoint: `${origin}/api/oauth/revoke`,
    scopes_supported: [...ALL_MCP_SCOPES],
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: [
      "none",
      "client_secret_post",
      "client_secret_basic",
    ],
    revocation_endpoint_auth_methods_supported: [
      "none",
      "client_secret_post",
      "client_secret_basic",
    ],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  };
}
