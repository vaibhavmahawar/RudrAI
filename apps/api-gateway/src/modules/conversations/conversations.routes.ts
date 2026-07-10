import type { FastifyInstance } from "fastify";
import type { Logger } from "@rudra/shared";
import type { Env } from "../../config/env.js";
import { makeAuthGuards } from "../auth/auth.guards.js";
import { ConversationsRepository } from "./conversations.repository.js";
import { ConversationsService } from "./conversations.service.js";
import { makeConversationsController } from "./conversations.controller.js";

/**
 * Wires conversations (Level 6 §3.6). Collection routes under
 * `/api/v1/projects/:projectId/conversations`; message listing under `/api/v1/conversations/:id`.
 * Session required everywhere; mutations require CSRF. Role checks live in the service.
 */
export function registerConversationRoutes(app: FastifyInstance, env: Env, log: Logger): void {
  const repo = new ConversationsRepository(app.prisma);
  const service = new ConversationsService(repo, app.prisma, log);
  const controller = makeConversationsController(service);
  const { requireAuth, requireCsrf } = makeAuthGuards(env);

  app.register(
    (scope, _opts, done) => {
      scope.get("/:projectId/conversations", { preHandler: requireAuth }, controller.list);
      scope.post(
        "/:projectId/conversations",
        { preHandler: [requireAuth, requireCsrf] },
        controller.create,
      );
      done();
    },
    { prefix: "/api/v1/projects" },
  );

  app.register(
    (scope, _opts, done) => {
      scope.get("/:conversationId/messages", { preHandler: requireAuth }, controller.messages);
      done();
    },
    { prefix: "/api/v1/conversations" },
  );
}
