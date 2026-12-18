import crypto from "node:crypto";

const CHALLENGE_REGEX = /^[A-Za-z0-9_-]{43,128}$/;
const VERIFIER_REGEX = /^[A-Za-z0-9._~-]{43,128}$/;

export function isValidPkceChallenge(challenge: string): boolean {
  return CHALLENGE_REGEX.test(challenge);
}

export function isValidPkceVerifier(verifier: string): boolean {
  return VERIFIER_REGEX.test(verifier);
}

export function computeS256Challenge(verifier: string): string {
  return crypto
    .createHash("sha256")
    .update(verifier, "ascii")
    .digest("base64url");
}

export function verifyPkceS256(verifier: string, expectedChallenge: string): boolean {
  if (!isValidPkceVerifier(verifier) || !isValidPkceChallenge(expectedChallenge)) {
    return false;
  }
  const computed = computeS256Challenge(verifier);
  const a = Buffer.from(computed, "ascii");
  const b = Buffer.from(expectedChallenge, "ascii");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
