import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import type Redis from "ioredis";
import { createLogger } from "@rudra/shared";
import type { PrismaClient } from "@rudra/db";
import type { Env } from "./config/env.js";
import type { AiEngineClient } from "./lib/ai-engine.client.js";
import { HttpAiEngineClient } from "./lib/ai-engine.client.js";
import { GraphCache } from "./lib/graph-cache.js";
import type { GitHubClient } from "./lib/github.js";
import { registerErrorHandler } from "./plugins/error-handler.js";
import { registerSecurityHeaders } from "./plugins/security-headers.js";
import { registerPerfBudget } from "./plugins/perf-budget.js";
import { registerPrisma } from "./plugins/prisma.js";
import { registerRedis } from "./plugins/redis.js";
import { registerSession } from "./plugins/session.js";
import { registerAuthRoutes } from "./modules/auth/auth.routes.js";
import { registerOrganizationRoutes } from "./modules/organizations/organizations.routes.js";
import { registerProjectRoutes } from "./modules/projects/projects.routes.js";
import { registerRepositoryRoutes } from "./modules/repositories/repositories.routes.js";
import { registerIntegrationRoutes } from "./modules/integrations/integrations.routes.js";
import { registerPromptRoutes } from "./modules/prompts/prompts.routes.js";
import { registerConversationRoutes } from "./modules/conversations/conversations.routes.js";
import { registerRunRoutes } from "./modules/runs/runs.routes.js";
import { registerMemoryRoutes } from "./modules/memory/memory.routes.js";
import { registerToolCallRoutes } from "./modules/tool-calls/tool-calls.routes.js";
import { registerEventsRoutes } from "./modules/events/events.routes.js";
import { registerEvaluationRoutes } from "./modules/evaluations/evaluations.routes.js";
import { registerGraphRoutes } from "./modules/graph/graph.routes.js";
import { registerDashboardRoutes } from "./modules/dashboard/dashboard.routes.js";
import { registerPreviewRoutes } from "./modules/preview/preview.routes.js";
import { registerStackRoutes } from "./modules/stacks/stacks.routes.js";

/** Optional overrides so tests can inject real (testcontainers) or fake clients. */
export interface AppDeps {
  redis?: Redis;
  prisma?: PrismaClient;
  /** Outbound GitHub client for repository validation; real in server.ts, fake in tests. */
  github?: GitHubClient;
  /** Client for the ai-engine internal seam; defaults to the real HTTP client from env. */
  aiEngine?: AiEngineClient;
}

/**
 * Builds the Fastify instance and registers cross-cutting plugins + domain modules.
 * Plugin order: error handler → cookie → cors → rate-limit → data clients → routes (Level 4 §4).
 */
export function buildApp(env: Env, deps: AppDeps = {}): FastifyInstance {
  const log = createLogger("api-gateway", env.LOG_LEVEL);

  // Hardening tunables (Milestone 29) — optional env with sensible defaults.
  const maxBodyBytes = env.MAX_BODY_BYTES ?? 1_048_576; // 1 MiB
  const globalRateMax = env.GLOBAL_RATE_LIMIT_MAX ?? 300;
  const globalRateWindow = env.GLOBAL_RATE_LIMIT_WINDOW ?? "1 minute";
  const perfBudgetMs = env.PERF_BUDGET_MS ?? 1500;

  const app = Fastify({ logger: false, trustProxy: true, bodyLimit: maxBodyBytes });

  registerErrorHandler(app, log);
  registerSecurityHeaders(app, env);

  app.register(cookie, { secret: env.SESSION_SECRET });
  app.register(cors, {
    origin:
      env.NODE_ENV === "production"
        ? env.WEB_ORIGIN.split(",").map((o) => o.trim())
        : true,
    credentials: true,
  });

  const redis = registerRedis(app, env, deps.redis);
  // Global per-IP rate limit protects every route; auth routes override with a stricter limit.
  // Healthchecks are exempt so container probes (and offline unit tests) never touch Redis.
  app.register(rateLimit, {
    global: true,
    max: globalRateMax,
    timeWindow: globalRateWindow,
    redis,
    allowList: (request) => request.url.startsWith("/health") || request.url.startsWith("/ready"),
  });
  registerPrisma(app, deps.prisma);
  registerSession(app, env, redis);

  const aiEngine: AiEngineClient =
    deps.aiEngine ?? new HttpAiEngineClient(env.AI_ENGINE_URL, env.INTERNAL_TOKEN);
  const graphCache = new GraphCache(redis, log);

  app.get("/health", async () => ({ status: "ok", service: "api-gateway" }));

  app.get("/ready", async (_request, reply) => {
    try {
      await app.prisma.$queryRaw`SELECT 1`;
      await app.redis.ping();
    } catch {
      return reply.status(503).send({ status: "degraded" });
    }
    // ai-engine is a separate process; its absence is reported, not fatal (Milestone 5 FR-7).
    const models = await aiEngine.models();
    return { status: "ok", aiEngine: models ? "ok" : "unreachable" };
  });

  registerAuthRoutes(app, env, log);
  registerOrganizationRoutes(app, env, log);
  registerProjectRoutes(app, env, log);
  registerRepositoryRoutes(app, env, log, deps.github, aiEngine, graphCache);
  registerIntegrationRoutes(app, env, log);
  registerPromptRoutes(app, env, log, aiEngine);
  registerConversationRoutes(app, env, log);
  registerRunRoutes(app, env, log, aiEngine);
  registerMemoryRoutes(app, env, log, aiEngine);
  registerToolCallRoutes(app, env);
  registerEventsRoutes(app, env);
  registerEvaluationRoutes(app, env, log, aiEngine);
  registerGraphRoutes(app, env, aiEngine, graphCache);
  registerDashboardRoutes(app, env);
  registerPreviewRoutes(app, env, log);
  registerStackRoutes(app, env, aiEngine);

  registerPerfBudget(app, perfBudgetMs, log);

  app.addHook("onReady", async () => {
    log.info("api-gateway ready", { port: env.API_GATEWAY_PORT });
  });

  return app;
}
