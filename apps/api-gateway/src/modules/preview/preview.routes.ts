import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Logger } from "@rudra/shared";
import type { Env } from "../../config/env.js";
import { HttpMcpRuntimeClient, type McpRuntimeClient } from "../../lib/mcp-runtime.client.js";
import { makeAuthGuards } from "../auth/auth.guards.js";
import { PreviewService } from "./preview.service.js";

interface RunParams {
  projectId: string;
  runId: string;
}

const pushBody = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9._-]+$/, "Repo name may only contain letters, digits, . _ -")
    .max(100)
    .optional(),
  private: z.boolean().optional(),
});

/**
 * Preview/Run stage routes (post-M30). Start/stop are authenticated mutations (CSRF); status is a
 * plain GET. Previews are per run — scoped under `/api/v1/projects/:projectId/runs/:runId/preview`
 * and requiring project membership + run ownership (enforced in the service).
 */
export function registerPreviewRoutes(
  app: FastifyInstance,
  env: Env,
  log: Logger,
  mcp?: McpRuntimeClient,
): void {
  const client = mcp ?? new HttpMcpRuntimeClient(env.MCP_RUNTIME_URL, env.INTERNAL_TOKEN);
  const service = new PreviewService(app.prisma, client, log);
  const { requireAuth, requireCsrf } = makeAuthGuards(env);

  app.register(
    (scope, _opts, done) => {
      scope.get(
        "/:projectId/runs/:runId/preview",
        { preHandler: requireAuth },
        async (request: FastifyRequest, reply: FastifyReply) => {
          const { projectId, runId } = request.params as RunParams;
          const status = await service.status(request.session!.userId, projectId, runId);
          await reply.status(200).send(status);
        },
      );
      scope.post(
        "/:projectId/runs/:runId/preview",
        { preHandler: [requireAuth, requireCsrf] },
        async (request: FastifyRequest, reply: FastifyReply) => {
          const { projectId, runId } = request.params as RunParams;
          const info = await service.start(request.session!.userId, projectId, runId);
          await reply.status(200).send(info);
        },
      );
      scope.delete(
        "/:projectId/runs/:runId/preview",
        { preHandler: [requireAuth, requireCsrf] },
        async (request: FastifyRequest, reply: FastifyReply) => {
          const { projectId, runId } = request.params as RunParams;
          const result = await service.stop(request.session!.userId, projectId, runId);
          await reply.status(200).send(result);
        },
      );
      scope.get(
        "/:projectId/runs/:runId/archive",
        { preHandler: requireAuth },
        async (request: FastifyRequest, reply: FastifyReply) => {
          const { projectId, runId } = request.params as RunParams;
          const zip = await service.archive(request.session!.userId, projectId, runId);
          await reply
            .header("content-type", "application/zip")
            .header("content-disposition", `attachment; filename="rudra-${runId}.zip"`)
            .send(zip);
        },
      );
      scope.post(
        "/:projectId/runs/:runId/github/push",
        { preHandler: [requireAuth, requireCsrf] },
        async (request: FastifyRequest, reply: FastifyReply) => {
          const { projectId, runId } = request.params as RunParams;
          const input = pushBody.parse(request.body);
          const result = await service.pushToGitHub(
            request.session!.userId,
            projectId,
            runId,
            input,
          );
          await reply.status(200).send(result);
        },
      );
      done();
    },
    { prefix: "/api/v1/projects" },
  );
}
