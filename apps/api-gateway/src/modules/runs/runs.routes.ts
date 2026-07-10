import type { FastifyInstance } from "fastify";
import type { Logger } from "@rudra/shared";
import type { Env } from "../../config/env.js";
import type { AiEngineClient } from "../../lib/ai-engine.client.js";
import { HttpMcpRuntimeClient } from "../../lib/mcp-runtime.client.js";
import { DomainEvents } from "../../lib/events.js";
import { makeAuthGuards } from "../auth/auth.guards.js";
import { RunsRepository } from "./runs.repository.js";
import { RunsService } from "./runs.service.js";
import { makeRunsController } from "./runs.controller.js";

/**
 * Wires runs + the Engineering Timeline (Level 6 §3.6, §5). Start/list under
 * `/api/v1/projects/:projectId/runs`; item + SSE stream under `/api/v1/runs/:runId`.
 * Session required everywhere; mutations require CSRF. The SSE stream is a GET (no CSRF) and
 * relies on the first-party session cookie.
 */
export function registerRunRoutes(
  app: FastifyInstance,
  env: Env,
  log: Logger,
  aiEngine: AiEngineClient,
): void {
  const repo = new RunsRepository(app.prisma);
  const events = new DomainEvents(app.prisma, app.redis, log);
  const mcpRuntime = new HttpMcpRuntimeClient(env.MCP_RUNTIME_URL, env.INTERNAL_TOKEN);
  const service = new RunsService(
    repo,
    app.prisma,
    events,
    aiEngine,
    log,
    env.AGENT_MODEL,
    mcpRuntime,
    env.CODING_MODEL ?? env.AGENT_MODEL,
  );
  const controller = makeRunsController(service, { redis: app.redis, prisma: app.prisma, log });
  const { requireAuth, requireCsrf } = makeAuthGuards(env);

  app.register(
    (scope, _opts, done) => {
      scope.get("/:projectId/runs", { preHandler: requireAuth }, controller.list);
      scope.post("/:projectId/runs", { preHandler: [requireAuth, requireCsrf] }, controller.start);
      scope.post(
        "/:projectId/runs/:runId/preview/repair",
        { preHandler: [requireAuth, requireCsrf] },
        controller.repairPreview,
      );
      scope.get("/:projectId/approvals", { preHandler: requireAuth }, controller.listApprovals);
      done();
    },
    { prefix: "/api/v1/projects" },
  );

  app.register(
    (scope, _opts, done) => {
      scope.post(
        "/:approvalId/decision",
        { preHandler: [requireAuth, requireCsrf] },
        controller.decideApproval,
      );
      done();
    },
    { prefix: "/api/v1/approvals" },
  );

  app.register(
    (scope, _opts, done) => {
      scope.get("/:runId", { preHandler: requireAuth }, controller.get);
      scope.get("/:runId/steps", { preHandler: requireAuth }, controller.steps);
      scope.get("/:runId/steps/:stepId", { preHandler: requireAuth }, controller.step);
      scope.get("/:runId/stream", { preHandler: requireAuth }, controller.streamRun);
      scope.post("/:runId/cancel", { preHandler: [requireAuth, requireCsrf] }, controller.cancel);
      done();
    },
    { prefix: "/api/v1/runs" },
  );
}
