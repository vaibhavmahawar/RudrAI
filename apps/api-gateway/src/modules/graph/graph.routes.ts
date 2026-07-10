import type { FastifyInstance } from "fastify";
import type { Env } from "../../config/env.js";
import type { AiEngineClient } from "../../lib/ai-engine.client.js";
import type { GraphCache } from "../../lib/graph-cache.js";
import { makeAuthGuards } from "../auth/auth.guards.js";
import { GraphRepository } from "./graph.repository.js";
import { GraphService } from "./graph.service.js";
import { makeGraphController } from "./graph.controller.js";

/**
 * Wires the read-only knowledge-graph traversals (Level 10 §6) under
 * `/api/v1/projects/:projectId/graph`. All GETs; membership is enforced in the service; results are
 * Redis-cached via the shared GraphCache (busted by a sync's version bump).
 */
export function registerGraphRoutes(
  app: FastifyInstance,
  env: Env,
  aiEngine: AiEngineClient,
  cache: GraphCache,
): void {
  const service = new GraphService(new GraphRepository(app.prisma), app.prisma, aiEngine, cache);
  const controller = makeGraphController(service);
  const { requireAuth } = makeAuthGuards(env);

  app.register(
    (scope, _opts, done) => {
      scope.get("/:projectId/graph/search", { preHandler: requireAuth }, controller.search);
      scope.get("/:projectId/graph/overview", { preHandler: requireAuth }, controller.overview);
      scope.get(
        "/:projectId/graph/functions/:signatureId/callers",
        { preHandler: requireAuth },
        controller.callers,
      );
      scope.get(
        "/:projectId/graph/functions/:signatureId/callees",
        { preHandler: requireAuth },
        controller.callees,
      );
      scope.get(
        "/:projectId/graph/functions/:signatureId/impact",
        { preHandler: requireAuth },
        controller.impact,
      );
      done();
    },
    { prefix: "/api/v1/projects" },
  );
}
