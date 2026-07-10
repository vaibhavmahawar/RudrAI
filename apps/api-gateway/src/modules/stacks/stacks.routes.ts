import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Env } from "../../config/env.js";
import type { AiEngineClient, StackOption } from "../../lib/ai-engine.client.js";
import { makeAuthGuards } from "../auth/auth.guards.js";

// Shown when ai-engine is unreachable so the run form always offers at least Auto.
const FALLBACK: StackOption[] = [
  { id: "auto", label: "Auto — let the Architect decide", category: "General", preview: "renders" },
];

/**
 * Target-stack catalogue for the run's stack selector (Preview/Run stage). Proxies the ai-engine's
 * single source of truth so adding a preset there needs no gateway change. Session-guarded read.
 */
export function registerStackRoutes(
  app: FastifyInstance,
  env: Env,
  aiEngine: AiEngineClient,
): void {
  const { requireAuth } = makeAuthGuards(env);
  app.get(
    "/api/v1/stacks",
    { preHandler: requireAuth },
    async (_request: FastifyRequest, reply: FastifyReply) => {
      const stacks = await aiEngine.listStacks();
      await reply.status(200).send({ stacks: stacks ?? FALLBACK });
    },
  );
}
