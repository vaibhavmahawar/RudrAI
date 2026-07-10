import type { FastifyInstance } from "fastify";
import type { Env } from "../../config/env.js";
import { makeAuthGuards } from "../auth/auth.guards.js";
import { EventsRepository } from "./events.repository.js";
import { EventsService } from "./events.service.js";
import { makeEventsController } from "./events.controller.js";

/**
 * Project activity feed (Level 13 §1, M22). Read-only view over the append-only event store;
 * the durable rows are written by runs.service (gateway) and mcp-runtime, this only exposes them.
 */
export function registerEventsRoutes(app: FastifyInstance, env: Env): void {
  const repo = new EventsRepository(app.prisma);
  const service = new EventsService(repo, app.prisma);
  const controller = makeEventsController(service);
  const { requireAuth } = makeAuthGuards(env);

  app.register(
    (scope, _opts, done) => {
      scope.get("/:projectId/events", { preHandler: requireAuth }, controller.list);
      done();
    },
    { prefix: "/api/v1/projects" },
  );
}
