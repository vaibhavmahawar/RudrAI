import type { FastifyInstance } from "fastify";
import type { Logger } from "@rudra/shared";
import type { Env } from "../../config/env.js";
import { makeAuthGuards } from "../auth/auth.guards.js";
import { OrganizationsRepository } from "./organizations.repository.js";
import { OrganizationsService } from "./organizations.service.js";
import { makeOrganizationsController } from "./organizations.controller.js";

/**
 * Wires the organizations module under `/api/v1/orgs` (Level 6 §3.2). Every route requires a
 * session; mutations additionally require a CSRF token. Role checks happen in the service.
 */
export function registerOrganizationRoutes(app: FastifyInstance, env: Env, log: Logger): void {
  const repo = new OrganizationsRepository(app.prisma);
  const service = new OrganizationsService(repo, app.prisma, log);
  const controller = makeOrganizationsController(service);
  const { requireAuth, requireCsrf } = makeAuthGuards(env);

  app.register(
    (scope, _opts, done) => {
      scope.get("/", { preHandler: requireAuth }, controller.listMyOrgs);
      scope.get("/:orgId", { preHandler: requireAuth }, controller.getOrg);
      scope.patch("/:orgId", { preHandler: [requireAuth, requireCsrf] }, controller.updateOrg);
      scope.get("/:orgId/members", { preHandler: requireAuth }, controller.listMembers);
      scope.post(
        "/:orgId/members",
        { preHandler: [requireAuth, requireCsrf] },
        controller.addMember,
      );
      scope.patch(
        "/:orgId/members/:userId",
        { preHandler: [requireAuth, requireCsrf] },
        controller.changeRole,
      );
      scope.delete(
        "/:orgId/members/:userId",
        { preHandler: [requireAuth, requireCsrf] },
        controller.removeMember,
      );
      done();
    },
    { prefix: "/api/v1/orgs" },
  );
}
