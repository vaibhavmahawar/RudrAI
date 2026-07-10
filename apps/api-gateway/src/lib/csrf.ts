import { randomBytes, timingSafeEqual } from "node:crypto";

/** Generates a CSRF token bound to a session (double-submit pattern, Level 6 §1). */
export function generateCsrfToken(): string {
  return randomBytes(24).toString("hex");
}

/** Constant-time comparison to avoid leaking token bytes via timing. */
export function csrfTokensMatch(expected: string | undefined, provided: string | undefined): boolean {
  if (!expected || !provided) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
