import type { FastifyInstance } from "fastify";
import type { Env } from "../../config/env.js";
import { makeAuthGuards } from "../auth/auth.guards.js";
import { DashboardRepository } from "./dashboard.repository.js";
import { DashboardService } from "./dashboard.service.js";
import { makeDashboardController } from "./dashboard.controller.js";

/**
 * Project Dashboard (Milestone 27). One read-only aggregation endpoint over runs/steps/tools/evals/
 * approvals; session required, membership enforced in the service.
 */
export function registerDashboardRoutes(app: FastifyInstance, env: Env): void {
  const service = new DashboardService(new DashboardRepository(app.prisma), app.prisma);
  const controller = makeDashboardController(service);
  const { requireAuth } = makeAuthGuards(env);

  app.register(
    (scope, _opts, done) => {
      scope.get("/:projectId/dashboard", { preHandler: requireAuth }, controller.summary);
      done();
    },
    { prefix: "/api/v1/projects" },
  );
}
