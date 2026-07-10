import { afterAll, beforeAll, describe, expect, it } from "vitest";
import Redis from "ioredis";
import type { FastifyInstance } from "fastify";
import { PrismaClient } from "@rudra/db";
import { buildApp } from "../../app.js";
import type { Env } from "../../config/env.js";
import type { AiEngineClient } from "../../lib/ai-engine.client.js";

/**
 * Deterministic offline embedder: a 1536-dim bag-of-words count vector. Cosine similarity then
 * reflects shared tokens, so search over indexed content ranks by word overlap — enough to assert
 * relevance without a real model. Matches the DB column dimension (vector(1536)).
 */
const DIM = 1536;
function embedText(text: string): number[] {
  const v = new Array<number>(DIM).fill(0);
  for (const tok of text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)) {
    let h = 0;
    for (let i = 0; i < tok.length; i += 1) h = (h * 31 + tok.charCodeAt(i)) >>> 0;
    const idx = h % DIM;
    v[idx] = (v[idx] ?? 0) + 1;
  }
  return v;
}

const fakeAiEngine: AiEngineClient = {
  async models() {
    return { providers: ["mock"], default: "mock" };
  },
  async renderPrompt() {
    return { ok: false, kind: "upstream" };
  },
  async complete() {
    return null;
  },
  async embed({ texts }) {
    return { model: "mock", provider: "mock", dim: DIM, vectors: texts.map(embedText) };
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

const stamp = Date.now();
const emailA = `mem-a-${stamp}@example.com`;
const emailB = `mem-b-${stamp}@example.com`;
const password = "correct-horse-battery-staple";

let app: FastifyInstance;
let prisma: PrismaClient;
let redis: Redis;

function sidFrom(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  return list.find((c) => c.startsWith("rudra_sid="))!.split(";")[0]!;
}
async function registerUser(email: string): Promise<{ sid: string; userId: string; orgId: string }> {
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/register", payload: { email, password } });
  const body = res.json();
  return { sid: sidFrom(res), userId: body.user.id, orgId: body.memberships[0].orgId };
}
async function csrfFor(sid: string): Promise<string> {
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/csrf", headers: { cookie: sid } });
  return res.json().csrfToken as string;
}
async function createProject(sid: string, orgId: string, name: string): Promise<string> {
  const csrf = await csrfFor(sid);
  const res = await app.inject({
    method: "POST",
    url: `/api/v1/orgs/${orgId}/projects`,
    headers: { cookie: sid, "x-csrf-token": csrf },
    payload: { name },
  });
  return res.json().id as string;
}
async function indexItems(sid: string, projectId: string, items: unknown): Promise<{ indexed: number; skipped: number }> {
  const csrf = await csrfFor(sid);
  const res = await app.inject({
    method: "POST",
    url: `/api/v1/projects/${projectId}/memory/index`,
    headers: { cookie: sid, "x-csrf-token": csrf },
    payload: { items },
  });
  expect(res.statusCode).toBe(200);
  return res.json();
}

describe.skipIf(!RUN)("memory integration (live Postgres + pgvector + Redis)", () => {
  let a: { sid: string; userId: string; orgId: string };
  let b: { sid: string; userId: string; orgId: string };
  let projectId: string;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });
    redis = new Redis(REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
    app = buildApp(env, { prisma, redis, aiEngine: fakeAiEngine });
    await app.ready();
    a = await registerUser(emailA);
    b = await registerUser(emailB);
    projectId = await createProject(a.sid, a.orgId, "Memory Host");
  });

  afterAll(async () => {
    if (app) await app.close();
    if (prisma) {
      const orgIds = [a?.orgId, b?.orgId].filter(Boolean) as string[];
      const userIds = [a?.userId, b?.userId].filter(Boolean) as string[];
      await prisma.embedding.deleteMany({ where: { projectId } });
      await prisma.auditLog.deleteMany({ where: { orgId: { in: orgIds } } });
      await prisma.project.deleteMany({ where: { orgId: { in: orgIds } } });
      await prisma.membership.deleteMany({ where: { orgId: { in: orgIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
      await prisma.$disconnect();
    }
    if (redis) redis.disconnect();
  });

  it("indexes items, dedupes unchanged content, and re-embeds on change", async () => {
    const first = await indexItems(a.sid, projectId, [
      { sourceType: "DOC", sourceId: "readme", content: "Rudra is an autonomous engineering platform" },
      { sourceType: "CODE", sourceId: "cat.ts", content: "the cat sat on the mat" },
    ]);
    expect(first).toEqual({ indexed: 2, skipped: 0 });

    const second = await indexItems(a.sid, projectId, [
      { sourceType: "DOC", sourceId: "readme", content: "Rudra is an autonomous engineering platform" },
    ]);
    expect(second).toEqual({ indexed: 0, skipped: 1 });

    const changed = await indexItems(a.sid, projectId, [
      { sourceType: "DOC", sourceId: "readme", content: "Rudra is an autonomous engineering copilot" },
    ]);
    expect(changed).toEqual({ indexed: 1, skipped: 0 });

    // No duplicate row created on re-embed (natural-key upsert).
    const count = await prisma.embedding.count({ where: { projectId } });
    expect(count).toBe(2);
  });

  it("returns the most relevant item first with a score and snippet", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/search?q=${encodeURIComponent("autonomous engineering")}&limit=5`,
      headers: { cookie: a.sid },
    });
    expect(res.statusCode).toBe(200);
    const data = res.json().data as { sourceType: string; sourceId: string; score: number; snippet: string }[];
    expect(data[0]!.sourceId).toBe("readme");
    expect(data[0]!.score).toBeGreaterThan(0);
    expect(data[0]!.snippet.length).toBeGreaterThan(0);
    expect(res.json().nextCursor).toBeNull();
  });

  it("filters by sourceType", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/search?q=cat&sourceType=CODE`,
      headers: { cookie: a.sid },
    });
    const data = res.json().data as { sourceType: string; sourceId: string }[];
    expect(data.every((d) => d.sourceType === "CODE")).toBe(true);
  });

  it("blocks another org's user (403) and unauthenticated access (401)", async () => {
    const cross = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/search?q=x`,
      headers: { cookie: b.sid },
    });
    expect(cross.statusCode).toBe(403);

    const anon = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/search?q=x` });
    expect(anon.statusCode).toBe(401);
  });
});
