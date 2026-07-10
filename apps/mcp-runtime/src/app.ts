import Fastify, { type FastifyInstance } from "fastify";
import Redis from "ioredis";
import { getPrisma, type PrismaClient } from "@rudra/db";
import {
  createLogger,
  SecretBox,
  HttpGitHubClient,
  type GitHubPublishClient,
  type GitHubToolClient,
} from "@rudra/shared";
import type { Env } from "./config/env.js";
import { registerErrorHandler } from "./lib/errors.js";
import { makeRequireInternalToken } from "./lib/auth.js";
import { ToolEvents, type ToolEventsEmitter } from "./lib/tracing.js";
import { ToolRegistry } from "./registry/index.js";
import { registerMockTools } from "./tools/mock.js";
import { registerFilesystemTools } from "./tools/filesystem/index.js";
import { registerProcTools } from "./tools/proc/index.js";
import { registerGitHubTools } from "./tools/github/index.js";
import { GitHubResolver } from "./tools/github/resolver.js";
import { ToolCallsRepository } from "./repository/tool-calls.repository.js";
import { ToolExecutor } from "./execution/executor.js";
import { registerToolRoutes } from "./modules/tools/tools.routes.js";
import { PreviewManager } from "./preview/manager.js";
import { registerPreviewRoutes } from "./modules/preview/preview.routes.js";
import { registerWorkspaceRoutes } from "./modules/workspace/workspace.routes.js";

/** Test/DI overrides so unit tests avoid real Postgres/Redis and can inject fakes. */
export interface AppDeps {
  prisma?: PrismaClient;
  redis?: Redis;
  registry?: ToolRegistry;
  events?: ToolEventsEmitter;
  github?: GitHubToolClient;
  githubPublish?: GitHubPublishClient;
}

/**
 * mcp-runtime: the tool-execution service and safety boundary (Level 9). Internal-only; every
 * `/internal/*` route requires `X-Internal-Token`. Owns a Prisma client + Redis so it can persist
 * `tool_calls` and emit-then-publish tool events itself (Level 13 §1).
 */
export function buildApp(env: Env, deps: AppDeps = {}): FastifyInstance {
  const log = createLogger("mcp-runtime", env.LOG_LEVEL);
  const app = Fastify({ logger: false });

  registerErrorHandler(app, log);

  const prisma = deps.prisma ?? getPrisma();
  const redis =
    deps.redis ?? new Redis(env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 3 });

  const githubResolver = new GitHubResolver(prisma, new SecretBox(env.INTEGRATION_ENC_KEY));
  const githubPublish = deps.githubPublish ?? new HttpGitHubClient();

  const registry = deps.registry ?? new ToolRegistry();
  if (!deps.registry) {
    registerMockTools(registry);
    registerFilesystemTools(registry, env.WORKSPACE_ROOT);
    registerProcTools(registry, env.WORKSPACE_ROOT, env.PROC_ALLOWLIST.split(","));
    const github = deps.github ?? new HttpGitHubClient();
    registerGitHubTools(registry, github, githubResolver);
  }

  const events = deps.events ?? new ToolEvents(prisma, redis, log);
  const repo = new ToolCallsRepository(prisma);
  const executor = new ToolExecutor(registry, repo, events, log);
  const requireInternalToken = makeRequireInternalToken(env.INTERNAL_TOKEN);

  app.get("/internal/health", async () => ({ status: "ok", service: "mcp-runtime" }));

  registerToolRoutes(app, registry, executor, requireInternalToken);

  // Preview/Run stage: serve a project's generated workspace on an ephemeral loopback port so a
  // human can open what the roles built. Loopback-bound; the URL uses PREVIEW_PUBLIC_HOST.
  const preview = new PreviewManager(env.WORKSPACE_ROOT, env.PREVIEW_PUBLIC_HOST, env.PREVIEW_BIND_HOST);
  registerPreviewRoutes(app, preview, requireInternalToken);

  // Workspace lifecycle + output: seed a stack skeleton (P0), export as .zip, publish to GitHub (P3).
  registerWorkspaceRoutes(
    app,
    { workspaceRoot: env.WORKSPACE_ROOT, githubResolver, github: githubPublish },
    requireInternalToken,
  );
  app.addHook("onClose", async () => {
    await preview.stopAll();
  });

  app.addHook("onReady", async () => {
    log.info("mcp-runtime ready", { port: env.MCP_RUNTIME_PORT, tools: registry.list().length });
  });

  return app;
}
