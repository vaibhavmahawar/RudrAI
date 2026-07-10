import type { FastifyInstance } from "fastify";
import { RepoProvider } from "@rudra/db";
import type { Logger } from "@rudra/shared";
import type { Env } from "../../config/env.js";
import type { AiEngineClient } from "../../lib/ai-engine.client.js";
import { DomainEvents } from "../../lib/events.js";
import type { GraphCache } from "../../lib/graph-cache.js";
import type { GitHubClient } from "../../lib/github.js";
import { SecretBox } from "../../lib/secret-box.js";
import { makeAuthGuards } from "../auth/auth.guards.js";
import { IntegrationsRepository } from "../integrations/integrations.repository.js";
import { IntegrationsService } from "../integrations/integrations.service.js";
import { RepositoriesRepository } from "./repositories.repository.js";
import { RepositoriesService } from "./repositories.service.js";
import { makeRepositoriesController } from "./repositories.controller.js";

/**
 * Wires the repositories module (Level 6 §3.4). Collection routes under
 * `/api/v1/projects/:projectId/repositories`; item routes under `/api/v1/repositories/:id`.
 * Session required everywhere; mutations require CSRF. Role checks live in the service.
 *
 * `github` is injected (real client in server.ts, fake in tests) so validation never hits the
 * network in tests. The token resolver reuses IntegrationsService to decrypt server-side only.
 */
export function registerRepositoryRoutes(
  app: FastifyInstance,
  env: Env,
  log: Logger,
  github?: GitHubClient,
  aiEngine?: AiEngineClient,
  graphCache?: GraphCache,
): void {
  const repo = new RepositoriesRepository(app.prisma);

  const secretBox = new SecretBox(env.INTEGRATION_ENC_KEY);
  const integrations = new IntegrationsService(
    new IntegrationsRepository(app.prisma),
    app.prisma,
    secretBox,
    log,
  );
  const resolveGithubToken = (projectId: string): Promise<string | null> =>
    integrations.getDecryptedToken(projectId, RepoProvider.GITHUB);

  const events = new DomainEvents(app.prisma, app.redis, log);
  const service = new RepositoriesService(repo, app.prisma, log, {
    github,
    resolveGithubToken,
    aiEngine,
    events,
    graphCache,
  });
  const controller = makeRepositoriesController(service);
  const { requireAuth, requireCsrf } = makeAuthGuards(env);

  app.register(
    (scope, _opts, done) => {
      scope.get("/:projectId/repositories", { preHandler: requireAuth }, controller.list);
      scope.post(
        "/:projectId/repositories",
        { preHandler: [requireAuth, requireCsrf] },
        controller.connect,
      );
      done();
    },
    { prefix: "/api/v1/projects" },
  );

  app.register(
    (scope, _opts, done) => {
      scope.delete("/:repositoryId", { preHandler: [requireAuth, requireCsrf] }, controller.remove);
      scope.post(
        "/:repositoryId/validate",
        { preHandler: [requireAuth, requireCsrf] },
        controller.validate,
      );
      scope.post(
        "/:repositoryId/sync",
        { preHandler: [requireAuth, requireCsrf] },
        controller.sync,
      );
      done();
    },
    { prefix: "/api/v1/repositories" },
  );
}
