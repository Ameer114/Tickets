import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  decryptSecret,
  encryptSecret,
  signOAuthState,
  verifyGitHubWebhookSignature,
  verifyOAuthState,
} from "../src/lib/crypto.ts";
import {
  acceptRepositoryInvitations,
  createGitHubAppJwt,
  createOrGetBranch,
  createOrGetOrganizationRepo,
  createOrGetPersonalRepo,
  deleteBranchRuleset,
  GitHubApiError,
  sanitizeBranchName,
  sanitizeRepoName,
  upsertBranchUserProtection,
  upsertSingleWriterBranchRuleset,
  verifyPersonalGitHubToken,
} from "../src/lib/github-client.ts";

process.env.VCS_ENCRYPTION_KEY = "test-vcs-encryption-secret-32-chars!!";
process.env.JWT_SECRET = "test-jwt-secret-for-oauth-state-checks!!";

test("encryptSecret and decryptSecret protect secrets with AES-256-GCM", () => {
  const secret = "-----BEGIN RSA PRIVATE KEY-----\nTEST\n-----END RSA PRIVATE KEY-----";
  const encrypted = encryptSecret(secret);

  assert.notEqual(encrypted, secret);
  assert.ok(!encrypted.includes("BEGIN RSA PRIVATE KEY"));
  assert.equal(decryptSecret(encrypted), secret);

  // Tampering must fail authentication tag verification
  const parts = encrypted.split(".");
  const tamperedCipher = Buffer.from(parts[2], "base64url");
  tamperedCipher[0] = tamperedCipher[0] ^ 0xff;
  const tampered = `${parts[0]}.${parts[1]}.${tamperedCipher.toString("base64url")}`;
  assert.throws(() => decryptSecret(tampered));
});

test("verifyGitHubWebhookSignature accepts valid HMAC-SHA256 and rejects invalid signatures", () => {
  const payload = JSON.stringify({ action: "opened", number: 12 });
  const secret = "whsec_test_secret_123";
  const validSig =
    "sha256=" +
    crypto.createHmac("sha256", secret).update(payload, "utf8").digest("hex");

  assert.equal(verifyGitHubWebhookSignature(payload, validSig, secret), true);
  assert.equal(
    verifyGitHubWebhookSignature(payload + " ", validSig, secret),
    false
  );
  assert.equal(
    verifyGitHubWebhookSignature(payload, "sha256=deadbeef", secret),
    false
  );
  assert.equal(verifyGitHubWebhookSignature(payload, null, secret), false);
});

test("signOAuthState and verifyOAuthState bind userId and nonce securely", async () => {
  const token = await signOAuthState({ userId: "user-42", nonce: "nonce-xyz" });
  const verified = await verifyOAuthState(token);
  assert.deepEqual(verified, { userId: "user-42", nonce: "nonce-xyz" });

  assert.equal(await verifyOAuthState(token + "tamper"), null);
});

test("sanitizeRepoName and sanitizeBranchName produce valid GitHub identifiers", () => {
  assert.equal(sanitizeRepoName("BuildVault Platform!", "BV"), "BuildVault-Platform");
  assert.equal(sanitizeRepoName("!!!", "BV"), "BV");

  assert.equal(
    sanitizeBranchName("BV-12", "Implement User Authentication!"),
    "BV-12-implement-user-authentication"
  );
  assert.equal(
    sanitizeBranchName("BV-13", "Fix bug..weird.lock"),
    "BV-13-fix-bug-weird-lock"
  );
});

test("createGitHubAppJwt produces valid RS256 token signed with App RSA key", () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });

  const jwt = createGitHubAppJwt("123456", privateKey);
  const [headerB64, payloadB64, sigB64] = jwt.split(".");
  assert.ok(headerB64 && payloadB64 && sigB64);

  const header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8"));
  const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  assert.equal(header.alg, "RS256");
  assert.equal(payload.iss, "123456");

  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(`${headerB64}.${payloadB64}`);
  assert.equal(verifier.verify(publicKey, sigB64, "base64url"), true);
});

test("Scenario 1 & 6: createOrGetOrganizationRepo checks existing repo idempotently before creating org repo", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];

  try {
    // 1. Repo does not exist yet (404) -> POST /orgs/acme/repos
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({ url, method, body: init?.body ? String(init.body) : undefined });

      if (url === "https://api.github.com/repos/acme/BuildVault" && method === "GET") {
        return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
      }

      return new Response(
        JSON.stringify({
          id: 9001,
          name: "BuildVault",
          full_name: "acme/BuildVault",
          html_url: "https://github.com/acme/BuildVault",
          default_branch: "main",
          private: true,
          owner: { login: "acme" },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } }
      );
    };

    const repo = await createOrGetOrganizationRepo({
      organization: "acme",
      name: "BuildVault",
      description: "Project tracker",
      isPrivate: true,
      token: "ghs_test",
    });

    assert.equal(repo.full_name, "acme/BuildVault");
    assert.equal(calls[0].url, "https://api.github.com/repos/acme/BuildVault");
    assert.equal(calls[1].url, "https://api.github.com/orgs/acme/repos");
    assert.equal(calls[1].method, "POST");

    // 2. Duplicate retry returns existing repo instead of creating duplicate
    calls.length = 0;
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({ url, method });
      return new Response(
        JSON.stringify({
          id: 9001,
          name: "BuildVault",
          full_name: "acme/BuildVault",
          html_url: "https://github.com/acme/BuildVault",
          default_branch: "main",
          private: true,
          owner: { login: "acme" },
        }),
        { status: 200 }
      );
    };

    const existing = await createOrGetOrganizationRepo({
      organization: "acme",
      name: "BuildVault",
      description: null,
      isPrivate: true,
      token: "ghs_test",
    });
    assert.equal(existing.id, 9001);
    assert.equal(calls.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Scenario 2: createOrGetBranch fetches real base branch commit SHA before creating ref", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];

  try {
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      requests.push({
        url,
        method,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });

      if (url.endsWith("/git/ref/heads/BV-12-implement-auth")) {
        return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
      }
      if (url.endsWith("/git/ref/heads/main")) {
        return new Response(
          JSON.stringify({ object: { sha: "abc123def4567890" } }),
          { status: 200 }
        );
      }
      if (url.endsWith("/git/refs") && method === "POST") {
        return new Response(
          JSON.stringify({
            ref: "refs/heads/BV-12-implement-auth",
            object: { sha: "abc123def4567890" },
          }),
          { status: 201 }
        );
      }
      return new Response(JSON.stringify({ message: "Not found" }), { status: 404 });
    };

    const created = await createOrGetBranch({
      owner: "acme",
      repo: "BuildVault",
      branchName: "BV-12-implement-auth",
      baseBranch: "main",
      token: "ghs_test",
    });

    assert.equal(created.sha, "abc123def4567890");
    assert.equal(created.ref, "refs/heads/BV-12-implement-auth");
    assert.equal(created.alreadyExisted, false);
    assert.equal(
      requests[1].url,
      "https://api.github.com/repos/acme/BuildVault/git/ref/heads/main"
    );
    assert.deepEqual(requests[2].body, {
      ref: "refs/heads/BV-12-implement-auth",
      sha: "abc123def4567890",
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Scenario 3, 4 & 5: single-writer ruleset enforces developer bypass actor & detects plan limits honestly", async () => {
  const originalFetch = globalThis.fetch;

  try {
    // 1. Ruleset created with Integration + single User bypass actors
    let capturedBody = null;
    globalThis.fetch = async (_input, init) => {
      if (init?.body) {
        capturedBody = JSON.parse(String(init.body));
      }
      return new Response(JSON.stringify({ id: 777 }), { status: 201 });
    };

    const ruleset = await upsertSingleWriterBranchRuleset({
      owner: "acme",
      repo: "BuildVault",
      branchName: "BV-12-implement-auth",
      ticketKey: "BV-12",
      assignedGitHubUserId: "445566",
      appId: "9988",
      token: "ghs_test",
    });

    assert.equal(ruleset.rulesetId, "777");
    assert.deepEqual(capturedBody?.bypass_actors, [
      { actor_id: 9988, actor_type: "Integration", bypass_mode: "always" },
      { actor_id: 445566, actor_type: "User", bypass_mode: "always" },
    ]);

    // 2. Plan limitation (GitHub Free private repo) throws GitHubApiError with isPlanLimitation=true
    globalThis.fetch = async () => {
      return new Response(
        JSON.stringify({
          message:
            "Upgrade to GitHub Pro or make this repository public to enable rulesets.",
        }),
        { status: 403 }
      );
    };

    await assert.rejects(
      () =>
        upsertSingleWriterBranchRuleset({
          owner: "acme",
          repo: "BuildVault",
          branchName: "BV-12-implement-auth",
          ticketKey: "BV-12",
          assignedGitHubUserId: "445566",
          appId: "9988",
          token: "ghs_test",
        }),
      (err) => err instanceof GitHubApiError && err.isPlanLimitation === true
    );

    // 3. Ruleset deletion succeeds cleanly even if already deleted (404)
    globalThis.fetch = async () => new Response(null, { status: 404 });
    await deleteBranchRuleset({
      owner: "acme",
      repo: "BuildVault",
      rulesetId: "777",
      token: "ghs_test",
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("PWA manifest & service worker security invariants", () => {
  const manifestSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/manifest.ts"),
    "utf8"
  );
  assert.ok(manifestSrc.includes('display: "standalone"'));
  assert.ok(manifestSrc.includes("/icons/icon-192.png"));
  assert.ok(manifestSrc.includes("/icons/icon-512.png"));
  assert.ok(fs.existsSync(path.join(process.cwd(), "public/icons/icon-192.png")));
  assert.ok(fs.existsSync(path.join(process.cwd(), "public/icons/icon-512.png")));

  const sw = fs.readFileSync(path.join(process.cwd(), "public/sw.js"), "utf8");
  assert.ok(sw.includes('url.pathname.startsWith("/api/")'));
  assert.ok(sw.includes('url.pathname.startsWith("/login")'));
  assert.ok(sw.includes('addEventListener("push"'));
});

test("Personal GitHub repo creation, token verification, invite auto-accept, and org branch protection", async () => {
  const originalFetch = globalThis.fetch;

  try {
    // 1. Verify token via GitHub /user API
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({ id: 707, login: "alice-dev", avatar_url: "https://avatars.githubusercontent.com/u/707" }),
        { status: 200, headers: { "x-oauth-scopes": "repo, read:user" } }
      );

    const verified = await verifyPersonalGitHubToken("ghp_test123");
    assert.equal(verified.id, "707");
    assert.equal(verified.login, "alice-dev");
    assert.deepEqual(verified.scopes, ["repo", "read:user"]);

    // 2. Personal repo creation uses POST /user/repos under project owner's account
    const calls = [];
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({ url, method });
      if (url.startsWith("https://api.github.com/repos/alice-dev/") && method === "GET") {
        return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
      }
      return new Response(
        JSON.stringify({
          id: 8001,
          name: "MyProject",
          full_name: "alice-dev/MyProject",
          html_url: "https://github.com/alice-dev/MyProject",
          default_branch: "main",
          private: true,
          owner: { login: "alice-dev" },
        }),
        { status: 201 }
      );
    };

    const personalRepo = await createOrGetPersonalRepo({
      ownerLogin: "alice-dev",
      name: "MyProject",
      description: "Owner workspace",
      isPrivate: true,
      token: "ghp_test123",
    });
    assert.equal(personalRepo.full_name, "alice-dev/MyProject");
    assert.equal(calls[1].url, "https://api.github.com/user/repos");
    assert.equal(calls[1].method, "POST");

    // 3. Collaborator invite auto-accept uses PATCH /user/repository_invitations/{id}
    let acceptedUrl = "";
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url === "https://api.github.com/user/repository_invitations" && method === "GET") {
        return new Response(
          JSON.stringify([{ id: 555, repository: { full_name: "alice-dev/MyProject" } }]),
          { status: 200 }
        );
      }
      acceptedUrl = url;
      return new Response(null, { status: 204 });
    };

    const accepted = await acceptRepositoryInvitations({
      owner: "alice-dev",
      repo: "MyProject",
      developerToken: "ghp_bob_token",
    });
    assert.equal(accepted, true);
    assert.equal(acceptedUrl, "https://api.github.com/user/repository_invitations/555");

    // 4. Org branch user protection restricts pushes strictly to claimed username
    let protectionPayload = null;
    globalThis.fetch = async (_input, init) => {
      protectionPayload = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ url: "..." }), { status: 200 });
    };

    await upsertBranchUserProtection({
      owner: "acme",
      repo: "BuildVault",
      branchName: "BV-12-implement-auth",
      allowedUsers: ["bob-dev"],
      token: "ghp_owner",
    });
    assert.deepEqual(protectionPayload?.restrictions?.users, ["bob-dev"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
