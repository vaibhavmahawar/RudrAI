import { afterAll, beforeAll, describe, expect, it } from "vitest";
import Redis from "ioredis";
import type { FastifyInstance } from "fastify";
import { PrismaClient } from "@rudra/db";
import { buildApp } from "../../app.js";
import type { Env } from "../../config/env.js";
import type { AiEngineClient, RenderResult } from "../../lib/ai-engine.client.js";

const RUN = process.env.RUN_INTEGRATION === "1";

const DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://rudra:rudra_dev_password@localhost:5439/rudra?schema=public";
const REDIS_URL = process.env.TEST_REDIS_URL ?? "redis://localhost:6379";

const env: Env = {
  NODE_ENV: "test",
  LOG_LEVEL: "error",
  API_GATEWAY_PORT: 4000,
  DATABASE_URL,
  REDIS_URL,
  SESSION_SECRET: "integration-test-session-secret-32ch",
  INTERNAL_TOKEN: "integration-internal-token",
  SESSION_COOKIE_NAME: "rudra_sid",
  SESSION_TTL_SECONDS: 3600,
  WEB_ORIGIN: "http://localhost:5173",
  AUTH_RATE_LIMIT_MAX: 1000,
  AUTH_RATE_LIMIT_WINDOW: "1 minute",
  INTEGRATION_ENC_KEY: "test-integration-encryption-key",
  AI_ENGINE_URL: "http://localhost:8000",
  EMBEDDING_MODEL: "mock",
  AGENT_MODEL: "mock",
  MCP_RUNTIME_URL: "http://localhost:4100",
};

// Offline ai-engine that actually renders (mirrors app/prompts/render.py) so render + missing-var
// behavior is exercised end-to-end without a live Python service.
const PLACEHOLDER = /\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g;
const fakeAiEngine: AiEngineClient = {
  async models() {
    return { providers: ["mock"], default: "mock" };
  },
  async renderPrompt({ content, variables }): Promise<RenderResult> {
    const missing = [...new Set([...content.matchAll(PLACEHOLDER)].map((m) => m[1]!))].filter(
      (name) => !(name in variables),
    );
    if (missing.length > 0) return { ok: false, kind: "invalid", missing };
    return { ok: true, rendered: content.replace(PLACEHOLDER, (_, n: string) => variables[n]!) };
  },
  async complete() {
    return null;
  },
  async embed() {
    return null;
  },
  async runStep() {
    return null;
  },
  async syncGraph() {
    return null;
  },
  async graphSearch() {
    return null;
  },
  async graphCallers() {
    return null;
  },
  async graphCallees() {
    return null;
  },
  async graphImpact() {
    return null;
  },
  async graphOverview() {
    return null;
  },
  async listStacks() {
    return null;
  },
  async classifyStack() {
    return null;
  },
  async judge() {
    return null;
  },
};

const stamp = Date.now();
const email = `prompt-${stamp}@example.com`;
const password = "correct-horse-battery-staple";
const key = `test.greet.${stamp}`;

let app: FastifyInstance;
let prisma: PrismaClient;
let redis: Redis;

function sidFrom(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  return list.find((c) => c.startsWith("rudra_sid="))!.split(";")[0]!;
}
async function csrfFor(sid: string): Promise<string> {
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/csrf", headers: { cookie: sid } });
  return res.json().csrfToken as string;
}

describe.skipIf(!RUN)("prompts integration (live Postgres + Redis)", () => {
  let sid: string;
  let userId: string;
  let orgId: string;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });
    redis = new Redis(REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
    app = buildApp(env, { prisma, redis, aiEngine: fakeAiEngine });
    await app.ready();
    const reg = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email, password },
    });
    sid = sidFrom(reg);
    userId = reg.json().user.id;
    orgId = reg.json().memberships[0].orgId;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (prisma) {
      await prisma.prompt.deleteMany({ where: { key } });
      await prisma.auditLog.deleteMany({ where: { actorUserId: userId } });
      await prisma.membership.deleteMany({ where: { orgId } });
      await prisma.user.deleteMany({ where: { id: userId } });
      await prisma.organization.deleteMany({ where: { id: orgId } });
      await prisma.$disconnect();
    }
    if (redis) redis.disconnect();
  });

  it("requires a session (401 unauthenticated)", async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/prompts" });
    expect(res.statusCode).toBe(401);
  });

  it("creates v1 then v2; v2 becomes active; versions lists both", async () => {
    const csrf = await csrfFor(sid);
    const v1 = await app.inject({
      method: "POST",
      url: "/api/v1/prompts",
      headers: { cookie: sid, "x-csrf-token": csrf },
      payload: { key, roleType: "BACKEND", content: "Hello {{name}}" },
    });
    expect(v1.statusCode).toBe(201);
    expect(v1.json()).toMatchObject({ version: 1, isActive: true, variables: ["name"] });

    const v2 = await app.inject({
      method: "POST",
      url: "/api/v1/prompts",
      headers: { cookie: sid, "x-csrf-token": csrf },
      payload: { key, content: "Hi {{name}} from {{repo}}" },
    });
    expect(v2.json().version).toBe(2);

    const active = await app.inject({ method: "GET", url: `/api/v1/prompts/${key}`, headers: { cookie: sid } });
    expect(active.json().version).toBe(2);

    const versions = await app.inject({
      method: "GET",
      url: `/api/v1/prompts/${key}/versions`,
      headers: { cookie: sid },
    });
    expect(versions.json().versions).toHaveLength(2);
  });

  it("activates v1 again", async () => {
    const csrf = await csrfFor(sid);
    const res = await app.inject({
      method: "POST",
      url: `/api/v1/prompts/${key}/versions/1/activate`,
      headers: { cookie: sid, "x-csrf-token": csrf },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().version).toBe(1);
    const active = await app.inject({ method: "GET", url: `/api/v1/prompts/${key}`, headers: { cookie: sid } });
    expect(active.json().version).toBe(1);
  });

  it("renders the active version; missing variables → 422 with details", async () => {
    const ok = await app.inject({
      method: "POST",
      url: `/api/v1/prompts/${key}/render`,
      headers: { cookie: sid },
      payload: { variables: { name: "Ada" } },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().rendered).toBe("Hello Ada"); // v1 active

    const bad = await app.inject({
      method: "POST",
      url: `/api/v1/prompts/${key}/render`,
      headers: { cookie: sid },
      payload: { variables: {} },
    });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().error.details.map((d: { field: string }) => d.field)).toContain("name");
  });
});
