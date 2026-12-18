import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { validateAuthorizationRequestParams } from "@/lib/oauth/authorization";
import { getOAuthIssuer, resolvePublicOrigin } from "@/lib/oauth/config";
import { upsertUserConsent } from "@/lib/oauth/storage";
import { issueAuthorizationCode } from "@/lib/oauth/tokens";
import { getAuthenticatedUser } from "@/services/auth.service";

function buildRedirectWithParams(
  baseUri: string,
  params: Record<string, string | null | undefined>
) {
  const target = new URL(baseUri);
  for (const [k, v] of Object.entries(params)) {
    if (v !== null && v !== undefined && v !== "") {
      target.searchParams.set(k, v);
    }
  }
  return target;
}

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const isPreview = sp.get("preview") === "1";

  const validated = await validateAuthorizationRequestParams(
    {
      responseType: sp.get("response_type"),
      clientId: sp.get("client_id"),
      redirectUri: sp.get("redirect_uri"),
      codeChallenge: sp.get("code_challenge"),
      codeChallengeMethod: sp.get("code_challenge_method"),
      scope: sp.get("scope"),
      resource: sp.get("resource"),
      state: sp.get("state"),
    },
    request
  );

  if (!validated.ok) {
    if (!isPreview && validated.safeRedirectUri) {
      const errorUrl = buildRedirectWithParams(validated.safeRedirectUri, {
        error: validated.error,
        error_description: validated.errorDescription,
        state: validated.state,
        iss: getOAuthIssuer(request),
      });
      return NextResponse.redirect(errorUrl, { status: 302 });
    }

    return NextResponse.json(
      {
        error: validated.error,
        error_description: validated.errorDescription,
      },
      { status: 400 }
    );
  }

  const token = request.cookies.get("token")?.value;
  const user = token ? await getAuthenticatedUser(token) : null;

  const origin = resolvePublicOrigin(request);
  const consentParams = new URLSearchParams();
  consentParams.set("response_type", "code");
  consentParams.set("client_id", validated.client.clientId);
  consentParams.set("redirect_uri", validated.redirectUri);
  consentParams.set("code_challenge", validated.codeChallenge);
  consentParams.set("code_challenge_method", "S256");
  consentParams.set("scope", validated.scopes.join(" "));
  if (validated.resource) consentParams.set("resource", validated.resource);
  if (validated.state) consentParams.set("state", validated.state);

  const consentPath = `/oauth/consent?${consentParams.toString()}`;

  if (isPreview) {
    if (!user) {
      return NextResponse.json(
        {
          error: "login_required",
          loginUrl: `/login?returnTo=${encodeURIComponent(consentPath)}`,
        },
        { status: 401 }
      );
    }

    return NextResponse.json(
      {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          globalRole: user.globalRole,
        },
        client: {
          clientId: validated.client.clientId,
          clientName: validated.client.clientName,
          clientUri: validated.client.clientUri,
          isCimd: validated.client.isCimd,
        },
        redirectUri: validated.redirectUri,
        scopes: validated.scopeDetails,
        resource: validated.resource,
        state: validated.state,
      },
      { status: 200 }
    );
  }

  if (!user) {
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set("returnTo", consentPath);
    return NextResponse.redirect(loginUrl, { status: 302 });
  }

  return NextResponse.redirect(new URL(consentPath, origin), { status: 302 });
}

const authorizeDecisionSchema = z.object({
  decision: z.enum(["approve", "deny"]),
  clientId: z.string().min(1),
  redirectUri: z.string().min(1),
  codeChallenge: z.string().min(1),
  codeChallengeMethod: z.literal("S256"),
  scope: z.string().optional(),
  resource: z.string().nullable().optional(),
  state: z.string().nullable().optional(),
});

export async function POST(request: NextRequest) {
  const token = request.cookies.get("token")?.value;
  const user = token ? await getAuthenticatedUser(token) : null;
  if (!user) {
    return NextResponse.json(
      {
        error: "login_required",
        error_description: "You must be signed in to authorize an application.",
      },
      { status: 401 }
    );
  }

  const rawBody = await request.json().catch(() => null);
  const parsed = authorizeDecisionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "invalid_request",
        error_description: parsed.error.issues.map((i) => i.message).join("; "),
      },
      { status: 400 }
    );
  }

  const validated = await validateAuthorizationRequestParams(
    {
      responseType: "code",
      clientId: parsed.data.clientId,
      redirectUri: parsed.data.redirectUri,
      codeChallenge: parsed.data.codeChallenge,
      codeChallengeMethod: parsed.data.codeChallengeMethod,
      scope: parsed.data.scope ?? null,
      resource: parsed.data.resource ?? null,
      state: parsed.data.state ?? null,
    },
    request
  );

  if (!validated.ok) {
    if (validated.safeRedirectUri) {
      const errRedirect = buildRedirectWithParams(validated.safeRedirectUri, {
        error: validated.error,
        error_description: validated.errorDescription,
        state: validated.state,
        iss: getOAuthIssuer(request),
      });
      return NextResponse.json(
        { redirectTo: errRedirect.toString(), error: validated.error },
        { status: 400 }
      );
    }
    return NextResponse.json(
      {
        error: validated.error,
        error_description: validated.errorDescription,
      },
      { status: 400 }
    );
  }

  const issuer = getOAuthIssuer(request);

  if (parsed.data.decision === "deny") {
    const deniedRedirect = buildRedirectWithParams(validated.redirectUri, {
      error: "access_denied",
      error_description: "The user denied the authorization request.",
      state: validated.state,
      iss: issuer,
    });
    return NextResponse.json(
      { redirectTo: deniedRedirect.toString() },
      { status: 200 }
    );
  }

  await upsertUserConsent({
    userId: user.id,
    clientId: validated.client.clientId,
    scopes: validated.scopes,
  });

  const code = await issueAuthorizationCode({
    clientId: validated.client.clientId,
    userId: user.id,
    redirectUri: validated.redirectUri,
    codeChallenge: validated.codeChallenge,
    codeChallengeMethod: validated.codeChallengeMethod,
    scopes: validated.scopes,
    resource: validated.resource,
    state: validated.state,
  });

  const successRedirect = buildRedirectWithParams(validated.redirectUri, {
    code,
    state: validated.state,
    iss: issuer,
  });

  return NextResponse.json(
    { redirectTo: successRedirect.toString() },
    { status: 200 }
  );
}
