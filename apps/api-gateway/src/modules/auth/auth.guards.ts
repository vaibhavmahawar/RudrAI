import type { FastifyReply, FastifyRequest } from "fastify";
import { AppError, ErrorCode } from "@rudra/shared";
import type { Env } from "../../config/env.js";
import { readSessionId } from "../../plugins/session.js";
import { csrfTokensMatch } from "../../lib/csrf.js";

export interface AuthGuards {
  requireAuth: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  requireCsrf: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
}

/**
 * `requireAuth` loads the session from the signed cookie into `request.session`.
 * `requireCsrf` enforces the double-submit token on state-changing authenticated requests
 * (Level 6 §1). Order matters: register requireAuth before requireCsrf.
 */
export function makeAuthGuards(env: Env): AuthGuards {
  async function requireAuth(request: FastifyRequest): Promise<void> {
    const id = readSessionId(request, env);
    const record = id ? await request.server.sessions.get(id) : null;
    if (!id || !record) {
      throw new AppError(ErrorCode.UNAUTHENTICATED, "Authentication required.");
    }
    request.session = { id, ...record };
  }

  async function requireCsrf(request: FastifyRequest): Promise<void> {
    const provided = request.headers["x-csrf-token"];
    const header = Array.isArray(provided) ? provided[0] : provided;
    if (!request.session || !csrfTokensMatch(request.session.csrfToken, header)) {
      throw new AppError(ErrorCode.FORBIDDEN, "Missing or invalid CSRF token.");
    }
  }

  return { requireAuth, requireCsrf };
}
