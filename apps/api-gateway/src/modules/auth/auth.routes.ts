import type { FastifyInstance } from "fastify";
import type { Logger } from "@rudra/shared";
import type { Env } from "../../config/env.js";
import { AuthRepository } from "./auth.repository.js";
import { AuthService } from "./auth.service.js";
import { makeAuthController } from "./auth.controller.js";
import { makeAuthGuards } from "./auth.guards.js";

/**
 * Wires the auth module under `/api/v1/auth` (Level 6 §4.1). Depends on `app.prisma` and
 * `app.sessions` already being decorated. `/register` + `/login` are rate-limited (FR/NFR);
 * `/logout` requires a valid session AND CSRF token.
 */
export function registerAuthRoutes(app: FastifyInstance, env: Env, log: Logger): void {
  const repo = new AuthRepository(app.prisma);
  const service = new AuthService(repo, app.sessions, log);
  const controller = makeAuthController(service, env);
  const { requireAuth, requireCsrf } = makeAuthGuards(env);

  const authRateLimit = {
    rateLimit: { max: env.AUTH_RATE_LIMIT_MAX, timeWindow: env.AUTH_RATE_LIMIT_WINDOW },
  };

  app.register(
    (scope, _opts, done) => {
      scope.post("/register", { config: authRateLimit }, controller.register);
      scope.post("/login", { config: authRateLimit }, controller.login);
      scope.get("/me", { preHandler: requireAuth }, controller.me);
      scope.post("/csrf", { preHandler: requireAuth }, controller.csrf);
      scope.post("/logout", { preHandler: [requireAuth, requireCsrf] }, controller.logout);
      done();
    },
    { prefix: "/api/v1/auth" },
  );
}
