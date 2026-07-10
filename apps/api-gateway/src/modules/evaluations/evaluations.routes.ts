import type { FastifyInstance } from "fastify";
import type { Logger } from "@rudra/shared";
import type { Env } from "../../config/env.js";
import type { AiEngineClient } from "../../lib/ai-engine.client.js";
import { DomainEvents } from "../../lib/events.js";
import { makeAuthGuards } from "../auth/auth.guards.js";
import { EvaluationsRepository } from "./evaluations.repository.js";
import { EvaluationsService } from "./evaluations.service.js";
import { makeEvaluationsController } from "./evaluations.controller.js";

/**
 * Wires evaluation (Milestone 25). Suites are project-scoped; evaluating a run calls the ai-engine
 * judge. Session required everywhere; mutations (create/update/evaluate) also require CSRF.
 */
export function registerEvaluationRoutes(
  app: FastifyInstance,
  env: Env,
  log: Logger,
  aiEngine: AiEngineClient,
): void {
  const repo = new EvaluationsRepository(app.prisma);
  const events = new DomainEvents(app.prisma, app.redis, log);
  const service = new EvaluationsService(repo, app.prisma, events, aiEngine, log);
  const controller = makeEvaluationsController(service);
  const { requireAuth, requireCsrf } = makeAuthGuards(env);

  app.register(
    (scope, _opts, done) => {
      scope.get("/:projectId/eval-suites", { preHandler: requireAuth }, controller.listSuites);
      scope.post(
        "/:projectId/eval-suites",
        { preHandler: [requireAuth, requireCsrf] },
        controller.createSuite,
      );
      scope.get(
        "/:projectId/evaluations",
        { preHandler: requireAuth },
        controller.listProjectEvaluations,
      );
      done();
    },
    { prefix: "/api/v1/projects" },
  );

  app.register(
    (scope, _opts, done) => {
      scope.get("/:suiteId", { preHandler: requireAuth }, controller.getSuite);
      scope.patch("/:suiteId", { preHandler: [requireAuth, requireCsrf] }, controller.updateSuite);
      done();
    },
    { prefix: "/api/v1/eval-suites" },
  );

  app.register(
    (scope, _opts, done) => {
      scope.post(
        "/:runId/evaluate",
        { preHandler: [requireAuth, requireCsrf] },
        controller.evaluateRun,
      );
      scope.get("/:runId/evaluations", { preHandler: requireAuth }, controller.listRunEvaluations);
      done();
    },
    { prefix: "/api/v1/runs" },
  );
}
