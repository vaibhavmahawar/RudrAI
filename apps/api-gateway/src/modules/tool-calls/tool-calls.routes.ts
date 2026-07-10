import type { FastifyInstance } from "fastify";
import type { Env } from "../../config/env.js";
import { makeAuthGuards } from "../auth/auth.guards.js";
import { ToolCallsRepository } from "./tool-calls.repository.js";
import { ToolCallsService } from "./tool-calls.service.js";
import { makeToolCallsController } from "./tool-calls.controller.js";

/**
 * Read-only tool-call traces for a step (Level 6 §4). The runtime that writes these lives in
 * mcp-runtime; the gateway only exposes them, membership-scoped, for the Timeline inspector.
 */
export function registerToolCallRoutes(app: FastifyInstance, env: Env): void {
  const repo = new ToolCallsRepository(app.prisma);
  const service = new ToolCallsService(repo, app.prisma);
  const controller = makeToolCallsController(service);
  const { requireAuth } = makeAuthGuards(env);

  app.register(
    (scope, _opts, done) => {
      scope.get("/:stepId/tool-calls", { preHandler: requireAuth }, controller.list);
      done();
    },
    { prefix: "/api/v1/run-steps" },
  );
}
