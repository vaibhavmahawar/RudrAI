import argon2 from "argon2";

/**
 * argon2id password hashing (Level 3 §3, Milestone 1 NFRs). Never log the plaintext or hash.
 * Defaults are argon2's recommended memory/time cost; tune via options if login p95 drifts.
 */
export function hashPassword(plaintext: string): Promise<string> {
  return argon2.hash(plaintext, { type: argon2.argon2id });
}

/** Constant-time verify. Returns false (never throws) on malformed hashes. */
export async function verifyPassword(hash: string, plaintext: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plaintext);
  } catch {
    return false;
  }
}
