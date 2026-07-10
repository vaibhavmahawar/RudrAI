import type { FastifyInstance } from "fastify";
import type { Logger } from "@rudra/shared";
import type { Env } from "../../config/env.js";
import type { AiEngineClient } from "../../lib/ai-engine.client.js";
import { makeAuthGuards } from "../auth/auth.guards.js";
import { MemoryRepository } from "./memory.repository.js";
import { MemoryService } from "./memory.service.js";
import { makeMemoryController } from "./memory.controller.js";

/**
 * Wires semantic memory (Level 6 §4.5, Level 8 §5). Both routes are project-scoped under
 * `/api/v1/projects/:projectId`; membership is enforced in the service. Indexing mutates so it
 * requires CSRF; search is a GET read.
 */
export function registerMemoryRoutes(
  app: FastifyInstance,
  env: Env,
  log: Logger,
  aiEngine: AiEngineClient,
): void {
  const repo = new MemoryRepository(app.prisma);
  const service = new MemoryService(repo, app.prisma, aiEngine, log, env.EMBEDDING_MODEL);
  const controller = makeMemoryController(service);
  const { requireAuth, requireCsrf } = makeAuthGuards(env);

  app.register(
    (scope, _opts, done) => {
      scope.get("/:projectId/search", { preHandler: requireAuth }, controller.search);
      scope.post(
        "/:projectId/memory/index",
        { preHandler: [requireAuth, requireCsrf] },
        controller.index,
      );
      done();
    },
    { prefix: "/api/v1/projects" },
  );
}
