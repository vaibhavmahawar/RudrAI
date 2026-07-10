import { timingSafeEqual } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import { AppError, ErrorCode } from "@rudra/shared";

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

/**
 * Guards every `/internal/*` route with the shared `X-Internal-Token` (Level 2, Level 9 §4).
 * mcp-runtime is never internet-facing; a missing/invalid token is a flat 401.
 */
export function makeRequireInternalToken(expected: string) {
  return async function requireInternalToken(
    request: FastifyRequest,
    _reply: FastifyReply,
  ): Promise<void> {
    const raw = request.headers["x-internal-token"];
    const token = Array.isArray(raw) ? raw[0] : raw;
    if (!token || !safeEqual(token, expected)) {
      throw new AppError(ErrorCode.UNAUTHENTICATED, "Missing or invalid X-Internal-Token.");
    }
  };
}
