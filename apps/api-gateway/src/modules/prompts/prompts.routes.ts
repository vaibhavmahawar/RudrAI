import type { FastifyInstance } from "fastify";
import type { Logger } from "@rudra/shared";
import type { Env } from "../../config/env.js";
import type { AiEngineClient } from "../../lib/ai-engine.client.js";
import { makeAuthGuards } from "../auth/auth.guards.js";
import { PromptsRepository } from "./prompts.repository.js";
import { PromptsService } from "./prompts.service.js";
import { makePromptsController } from "./prompts.controller.js";

/**
 * Wires the prompt registry (Milestone 6). The registry is a global, append-only platform
 * resource (not tenant-scoped — see the milestone's design decision), so routes require only a
 * session; mutations additionally require CSRF. Rendering delegates to ai-engine via `aiEngine`.
 */
export function registerPromptRoutes(
  app: FastifyInstance,
  env: Env,
  log: Logger,
  aiEngine: AiEngineClient,
): void {
  const repo = new PromptsRepository(app.prisma);
  const service = new PromptsService(repo, aiEngine, log);
  const controller = makePromptsController(service);
  const { requireAuth, requireCsrf } = makeAuthGuards(env);

  app.register(
    (scope, _opts, done) => {
      scope.get("/", { preHandler: requireAuth }, controller.list);
      scope.post("/", { preHandler: [requireAuth, requireCsrf] }, controller.create);
      scope.get("/:key/versions", { preHandler: requireAuth }, controller.versions);
      scope.get("/:key", { preHandler: requireAuth }, controller.getActive);
      scope.post(
        "/:key/versions/:version/activate",
        { preHandler: [requireAuth, requireCsrf] },
        controller.activate,
      );
      // Render is read-like (no state change) but POSTs a body; session-only, no CSRF.
      scope.post("/:key/render", { preHandler: requireAuth }, controller.render);
      done();
    },
    { prefix: "/api/v1/prompts" },
  );
}
