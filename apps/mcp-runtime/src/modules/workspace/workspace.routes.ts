import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import { archiveWorkspace } from "../../preview/archive.js";
import { seedWorkspace } from "../../preview/templates.js";

const seedBody = z.object({
  projectId: z.string().min(1).max(200),
  runId: z.string().min(1).max(200),
  stack: z.string().min(1).max(64).optional(),
});

const runParams = z.object({
  projectId: z.string().min(1).max(200),
  runId: z.string().min(1).max(200),
});

export interface WorkspaceRouteDeps {
  workspaceRoot: string;
}

/**
 * Internal seam for a run's workspace lifecycle + output (P0 seed, export as .zip). The api-gateway
 * calls these after checking project membership; every route requires `X-Internal-Token`.
 */
export function registerWorkspaceRoutes(
  app: FastifyInstance,
  deps: WorkspaceRouteDeps,
  requireInternalToken: preHandlerHookHandler,
): void {
  const { workspaceRoot } = deps;

  // Seed a run's workspace with its stack skeleton before the roles build on top of it.
  app.post("/internal/workspace/seed", { preHandler: requireInternalToken }, async (req, reply) => {
    const { projectId, runId, stack } = seedBody.parse(req.body);
    const result = seedWorkspace(workspaceRoot, projectId, runId, stack);
    await reply.status(200).send(result);
  });

  // Download the run's generated source as a .zip (excludes deps/build output).
  app.get<{ Params: { projectId: string; runId: string } }>(
    "/internal/workspace/:projectId/:runId/archive",
    { preHandler: requireInternalToken },
    async (req, reply) => {
      const { projectId, runId } = runParams.parse(req.params);
      const zip = archiveWorkspace(workspaceRoot, projectId, runId);
      if (!zip) {
        await reply.status(404).send({ error: "workspace_not_found" });
        return;
      }
      await reply
        .header("content-type", "application/zip")
        .header("content-length", zip.length)
        .send(zip);
    },
  );
}
