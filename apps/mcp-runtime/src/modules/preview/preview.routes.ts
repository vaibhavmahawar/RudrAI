import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import type { PreviewManager } from "../../preview/manager.js";

const startBody = z.object({
  projectId: z.string().min(1).max(200),
  runId: z.string().min(1).max(200),
  stack: z.string().min(1).max(64).optional(),
});
const runBody = z.object({
  projectId: z.string().min(1).max(200),
  runId: z.string().min(1).max(200),
});
const runParams = z.object({
  projectId: z.string().min(1).max(200),
  runId: z.string().min(1).max(200),
});

/**
 * Internal seam for the Preview/Run stage (post-M30). The api-gateway proxies here after checking
 * project membership; there is no public surface. Every route requires `X-Internal-Token`. Previews
 * are per run — the workspace served is `WORKSPACE_ROOT/{projectId}/{runId}`.
 */
export function registerPreviewRoutes(
  app: FastifyInstance,
  manager: PreviewManager,
  requireInternalToken: preHandlerHookHandler,
): void {
  app.post("/internal/preview/start", { preHandler: requireInternalToken }, async (req, reply) => {
    const { projectId, runId, stack } = startBody.parse(req.body);
    try {
      const info = await manager.start(projectId, runId, stack);
      await reply.status(200).send(info);
    } catch (err) {
      // No workspace on disk for this run (e.g. it wrote no files) — a clear 404, not a 500.
      if (err instanceof Error && err.message === "workspace not found") {
        await reply.status(404).send({ error: "workspace_not_found" });
        return;
      }
      throw err;
    }
  });

  app.get<{ Params: { projectId: string; runId: string } }>(
    "/internal/preview/:projectId/:runId",
    { preHandler: requireInternalToken },
    async (req, reply) => {
      const { projectId, runId } = runParams.parse(req.params);
      const info = await manager.status(projectId, runId);
      await reply.status(200).send(info ?? { status: "stopped" });
    },
  );

  app.post("/internal/preview/stop", { preHandler: requireInternalToken }, async (req, reply) => {
    const { projectId, runId } = runBody.parse(req.body);
    const stopped = await manager.stop(projectId, runId);
    await reply.status(200).send({ stopped });
  });

  // Runtime check: load the running preview in a headless browser and report real browser errors so
  // the gateway can auto-heal a preview that boots but doesn't actually work.
  app.post("/internal/preview/verify", { preHandler: requireInternalToken }, async (req, reply) => {
    const { projectId, runId } = runBody.parse(req.body);
    const result = await manager.verify(projectId, runId);
    await reply.status(200).send(result);
  });
}
