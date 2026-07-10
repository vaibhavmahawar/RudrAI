import { afterAll, beforeAll, describe, expect, it } from "vitest";
import Redis from "ioredis";
import type { FastifyInstance } from "fastify";
import { PrismaClient } from "@rudra/db";
import { buildApp } from "../../app.js";
import type { Env } from "../../config/env.js";
import { SecretBox } from "../../lib/secret-box.js";

const RUN = process.env.RUN_INTEGRATION === "1";

const DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://rudra:rudra_dev_password@localhost:5439/rudra?schema=public";
const REDIS_URL = process.env.TEST_REDIS_URL ?? "redis://localhost:6379";
const ENC_KEY = "test-integration-encryption-key";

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
  INTEGRATION_ENC_KEY: ENC_KEY,
  AI_ENGINE_URL: "http://localhost:8000",
  EMBEDDING_MODEL: "mock",
  AGENT_MODEL: "mock",
  MCP_RUNTIME_URL: "http://localhost:4100",
};

const stamp = Date.now();
const emailA = `int-a-${stamp}@example.com`;
const emailB = `int-b-${stamp}@example.com`;
const password = "correct-horse-battery-staple";
const TOKEN = "ghp_liveTESTtoken_ABCD6789";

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

describe.skipIf(!RUN)("integrations integration (live Postgres + Redis)", () => {
  let a: { sid: string; userId: string; orgId: string };
  let b: { sid: string; userId: string; orgId: string };
  let projectId: string;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });
    redis = new Redis(REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
    app = buildApp(env, { prisma, redis });
    await app.ready();
    a = await registerUser(emailA);
    b = await registerUser(emailB);
    projectId = await createProject(a.sid, a.orgId, "Secrets Host");
    // Add B into A's org as a MEMBER for the non-admin checks.
    const csrfA = await csrfFor(a.sid);
    await app.inject({
      method: "POST",
      url: `/api/v1/orgs/${a.orgId}/members`,
      headers: { cookie: a.sid, "x-csrf-token": csrfA },
      payload: { email: emailB },
    });
  });

  afterAll(async () => {
    if (app) await app.close();
    if (prisma) {
      const orgIds = [a?.orgId, b?.orgId].filter(Boolean) as string[];
      const userIds = [a?.userId, b?.userId].filter(Boolean) as string[];
      await prisma.auditLog.deleteMany({ where: { orgId: { in: orgIds } } });
      await prisma.integration.deleteMany({ where: { project: { orgId: { in: orgIds } } } });
      await prisma.project.deleteMany({ where: { orgId: { in: orgIds } } });
      await prisma.membership.deleteMany({ where: { orgId: { in: orgIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
      await prisma.$disconnect();
    }
    if (redis) redis.disconnect();
  });

  it("stores the token encrypted; response and DB never expose plaintext", async () => {
    const csrf = await csrfFor(a.sid);
    const set = await app.inject({
      method: "PUT",
      url: `/api/v1/projects/${projectId}/integrations/GITHUB`,
      headers: { cookie: a.sid, "x-csrf-token": csrf },
      payload: { token: TOKEN },
    });
    expect(set.statusCode).toBe(200);
    const body = set.json();
    expect(body.last4).toBe("6789");
    expect(JSON.stringify(body)).not.toContain(TOKEN);

    const row = await prisma.integration.findFirst({ where: { projectId } });
    expect(row).not.toBeNull();
    expect(row!.encryptedToken).not.toContain(TOKEN);
    // Server can recover the original with the same key.
    expect(new SecretBox(ENC_KEY).decrypt(row!.encryptedToken)).toBe(TOKEN);
  });

  it("list returns a token-free view for any member", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/integrations`,
      headers: { cookie: b.sid },
    });
    expect(res.statusCode).toBe(200);
    const list = res.json().integrations;
    expect(list).toHaveLength(1);
    expect(list[0].last4).toBe("6789");
    expect(JSON.stringify(list)).not.toContain(TOKEN);
  });

  it("MEMBER cannot set or remove a token (403)", async () => {
    const csrfB = await csrfFor(b.sid);
    const set = await app.inject({
      method: "PUT",
      url: `/api/v1/projects/${projectId}/integrations/GITHUB`,
      headers: { cookie: b.sid, "x-csrf-token": csrfB },
      payload: { token: "ghp_member_attempt" },
    });
    expect(set.statusCode).toBe(403);
  });

  it("ADMIN/OWNER removes the token (204) then list is empty", async () => {
    const csrf = await csrfFor(a.sid);
    const del = await app.inject({
      method: "DELETE",
      url: `/api/v1/projects/${projectId}/integrations/GITHUB`,
      headers: { cookie: a.sid, "x-csrf-token": csrf },
    });
    expect(del.statusCode).toBe(204);

    const list = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/integrations`,
      headers: { cookie: a.sid },
    });
    expect(list.json().integrations).toHaveLength(0);
  });
});
