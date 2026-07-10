import type { FastifyInstance } from "fastify";
import type { Logger } from "@rudra/shared";
import type { Env } from "../../config/env.js";
import { SecretBox } from "../../lib/secret-box.js";
import { makeAuthGuards } from "../auth/auth.guards.js";
import { IntegrationsRepository } from "./integrations.repository.js";
import { IntegrationsService } from "./integrations.service.js";
import { makeIntegrationsController } from "./integrations.controller.js";

/**
 * Wires the integrations module (Level 6 §3.4) under `/api/v1/projects/:projectId/integrations`.
 * Session required; token writes require CSRF + ADMIN (enforced in the service). Tokens are
 * encrypted with a key derived from INTEGRATION_ENC_KEY and never returned.
 */
export function registerIntegrationRoutes(app: FastifyInstance, env: Env, log: Logger): void {
  const repo = new IntegrationsRepository(app.prisma);
  const secretBox = new SecretBox(env.INTEGRATION_ENC_KEY);
  const service = new IntegrationsService(repo, app.prisma, secretBox, log);
  const controller = makeIntegrationsController(service);
  const { requireAuth, requireCsrf } = makeAuthGuards(env);

  app.register(
    (scope, _opts, done) => {
      scope.get("/:projectId/integrations", { preHandler: requireAuth }, controller.list);
      scope.put(
        "/:projectId/integrations/:provider",
        { preHandler: [requireAuth, requireCsrf] },
        controller.set,
      );
      scope.delete(
        "/:projectId/integrations/:provider",
        { preHandler: [requireAuth, requireCsrf] },
        controller.remove,
      );
      done();
    },
    { prefix: "/api/v1/projects" },
  );
}
