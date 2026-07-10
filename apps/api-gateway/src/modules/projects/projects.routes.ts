import type { FastifyInstance } from "fastify";
import type { Logger } from "@rudra/shared";
import type { Env } from "../../config/env.js";
import { makeAuthGuards } from "../auth/auth.guards.js";
import { ProjectsRepository } from "./projects.repository.js";
import { ProjectsService } from "./projects.service.js";
import { makeProjectsController } from "./projects.controller.js";

/**
 * Wires the projects module (Level 6 §3.3). Org-scoped collection routes live under
 * `/api/v1/orgs/:orgId/projects`; item routes under `/api/v1/projects/:projectId`. Every route
 * requires a session; mutations additionally require a CSRF token. Role checks are in the service.
 */
export function registerProjectRoutes(app: FastifyInstance, env: Env, log: Logger): void {
  const repo = new ProjectsRepository(app.prisma);
  const service = new ProjectsService(repo, app.prisma, log);
  const controller = makeProjectsController(service);
  const { requireAuth, requireCsrf } = makeAuthGuards(env);

  app.register(
    (scope, _opts, done) => {
      scope.get("/:orgId/projects", { preHandler: requireAuth }, controller.list);
      scope.post(
        "/:orgId/projects",
        { preHandler: [requireAuth, requireCsrf] },
        controller.create,
      );
      done();
    },
    { prefix: "/api/v1/orgs" },
  );

  app.register(
    (scope, _opts, done) => {
      scope.get("/:projectId", { preHandler: requireAuth }, controller.get);
      scope.patch("/:projectId", { preHandler: [requireAuth, requireCsrf] }, controller.update);
      scope.delete("/:projectId", { preHandler: [requireAuth, requireCsrf] }, controller.remove);
      done();
    },
    { prefix: "/api/v1/projects" },
  );
}
