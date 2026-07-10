import { afterAll, beforeAll, describe, expect, it } from "vitest";
import Redis from "ioredis";
import type { FastifyInstance } from "fastify";
import { PrismaClient } from "@rudra/db";
import { buildApp } from "../../app.js";
import type { Env } from "../../config/env.js";
import type { AiEngineClient } from "../../lib/ai-engine.client.js";

/** Offline ai-engine: echoes the last user message like the real Mock provider. */
const fakeAiEngine: AiEngineClient = {
  async models() {
    return { providers: ["mock"], default: "mock" };
  },
  async renderPrompt() {
    return { ok: false, kind: "upstream" };
  },
  async complete({ messages }) {
    const lastUser = [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
    return {
      model: "mock",
      provider: "mock",
      content: `[mock] ${lastUser}`,
      finishReason: "stop",
      usage: { promptTokens: 1, completionTokens: 2 },
    };
  },
  async runStep(input) {
    if (input.roleType === "PLANNER") {
      const plan = (input.roleFlow ?? ["ARCHITECT", "BACKEND"]).map((rt) => ({
        roleType: rt,
        title: `${rt} step`,
      }));
      return {
        roleType: "PLANNER",
        output: { plan },
        reasoningSummary: "planned",
        promptKey: "planner.plan",
        promptVersion: 1,
        provider: "mock",
        model: "mock",
        usage: { promptTokens: 1, completionTokens: 1 },
      };
    }
    return {
      roleType: input.roleType,
      output: { content: `[mock] ${input.requirement}` },
      reasoningSummary: "done",
      promptKey: "role.generic",
      promptVersion: 1,
      provider: "mock",
      model: "mock",
      usage: { promptTokens: 1, completionTokens: 2 },
    };
  },
  async embed() {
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
const emailA = `run-a-${stamp}@example.com`;
const emailB = `run-b-${stamp}@example.com`;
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
async function pollUntilTerminal(sid: string, runId: string): Promise<string> {
  for (let i = 0; i < 100; i += 1) {
    const res = await app.inject({ method: "GET", url: `/api/v1/runs/${runId}`, headers: { cookie: sid } });
    const status = res.json().status as string;
    if (["COMPLETED", "FAILED", "CANCELLED"].includes(status)) return status;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("run did not reach a terminal state");
}

describe.skipIf(!RUN)("runs integration (live Postgres + Redis)", () => {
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
    projectId = await createProject(a.sid, a.orgId, "Run Host");
  });

  afterAll(async () => {
    if (app) await app.close();
    if (prisma) {
      const orgIds = [a?.orgId, b?.orgId].filter(Boolean) as string[];
      const userIds = [a?.userId, b?.userId].filter(Boolean) as string[];
      const projectIds = [projectId].filter(Boolean);
      await prisma.event.deleteMany({ where: { projectId: { in: projectIds } } });
      await prisma.runStep.deleteMany({ where: { run: { projectId: { in: projectIds } } } });
      await prisma.message.deleteMany({ where: { conversation: { projectId: { in: projectIds } } } });
      await prisma.run.deleteMany({ where: { projectId: { in: projectIds } } });
      await prisma.conversation.deleteMany({ where: { projectId: { in: projectIds } } });
      await prisma.auditLog.deleteMany({ where: { orgId: { in: orgIds } } });
      await prisma.project.deleteMany({ where: { orgId: { in: orgIds } } });
      await prisma.membership.deleteMany({ where: { orgId: { in: orgIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
      await prisma.$disconnect();
    }
    if (redis) redis.disconnect();
  });

  it("starts a run (202) that plans then executes role steps to COMPLETED with durable events", async () => {
    const csrf = await csrfFor(a.sid);
    const start = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/runs`,
      headers: { cookie: a.sid, "x-csrf-token": csrf },
      payload: { requirement: "Build a notifier", roleFlow: ["BACKEND"] },
    });
    expect(start.statusCode).toBe(202);
    const runId = start.json().run.id as string;
    expect(start.json().streamUrl).toBe(`/api/v1/runs/${runId}/stream`);

    expect(await pollUntilTerminal(a.sid, runId)).toBe("COMPLETED");

    const steps = await app.inject({ method: "GET", url: `/api/v1/runs/${runId}/steps`, headers: { cookie: a.sid } });
    const rows = steps.json().steps as { roleType: string; status: string; output: Record<string, unknown> }[];
    expect(rows.map((s) => s.roleType)).toEqual(["PLANNER", "BACKEND"]);
    expect(rows.every((s) => s.status === "SUCCEEDED")).toBe(true);
    expect((rows[0]!.output.plan as unknown[]).length).toBe(1);
    expect(rows[1]!.output.content).toBe("[mock] Build a notifier");

    const types = (await prisma.event.findMany({ where: { runId }, select: { type: true } })).map(
      (e) => e.type,
    );
    expect(types).toEqual(
      expect.arrayContaining(["RunStarted", "AgentStarted", "AgentFinished", "RunFinished"]),
    );
  });

  it("appends USER + ASSISTANT messages when a conversation is linked", async () => {
    const csrf = await csrfFor(a.sid);
    const conv = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/conversations`,
      headers: { cookie: a.sid, "x-csrf-token": csrf },
      payload: { title: "Thread" },
    });
    const conversationId = conv.json().id as string;

    const start = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/runs`,
      headers: { cookie: a.sid, "x-csrf-token": csrf },
      payload: { requirement: "Add search", conversationId },
    });
    await pollUntilTerminal(a.sid, start.json().run.id);

    const msgs = await app.inject({
      method: "GET",
      url: `/api/v1/conversations/${conversationId}/messages`,
      headers: { cookie: a.sid },
    });
    expect(msgs.json().messages.map((m: { role: string }) => m.role)).toEqual(["USER", "ASSISTANT"]);
  });

  it("blocks another org's user (403) and unauthenticated access (401)", async () => {
    const csrf = await csrfFor(a.sid);
    const start = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/runs`,
      headers: { cookie: a.sid, "x-csrf-token": csrf },
      payload: { requirement: "Private work" },
    });
    const runId = start.json().run.id as string;

    const cross = await app.inject({ method: "GET", url: `/api/v1/runs/${runId}`, headers: { cookie: b.sid } });
    expect(cross.statusCode).toBe(403);

    const anon = await app.inject({ method: "GET", url: `/api/v1/runs/${runId}` });
    expect(anon.statusCode).toBe(401);
  });
});
