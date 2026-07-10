import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import type { ToolExecutor } from "../../execution/executor.js";
import type { ToolRegistry } from "../../registry/index.js";
import { makeToolsController } from "./tools.controller.js";

/**
 * The internal tool seam (Level 6 §6.2). Discovery is a GET; execution is a POST. Both require the
 * internal token. There is no public surface here — the runtime is never internet-facing.
 */
export function registerToolRoutes(
  app: FastifyInstance,
  registry: ToolRegistry,
  executor: ToolExecutor,
  requireInternalToken: preHandlerHookHandler,
): void {
  const controller = makeToolsController(registry, executor);
  app.get("/internal/tools", { preHandler: requireInternalToken }, controller.list);
  app.post("/internal/tools/run", { preHandler: requireInternalToken }, controller.run);
}
