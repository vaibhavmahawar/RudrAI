import { afterAll, beforeAll, describe, expect, it } from "vitest";
import Redis from "ioredis";
import type { FastifyInstance } from "fastify";
import { PrismaClient } from "@rudra/db";
import { buildApp } from "../../app.js";
import type { Env } from "../../config/env.js";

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
const emailA = `org-a-${stamp}@example.com`;
const emailB = `org-b-${stamp}@example.com`;
const password = "correct-horse-battery-staple";

let app: FastifyInstance;
let prisma: PrismaClient;
let redis: Redis;

function sidFrom(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  const match = list.find((c) => c.startsWith("rudra_sid="));
  return match!.split(";")[0]!;
}

async function registerUser(
  email: string,
): Promise<{ sid: string; userId: string; orgId: string }> {
  const res = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: { email, password },
  });
  const body = res.json();
  return { sid: sidFrom(res), userId: body.user.id, orgId: body.memberships[0].orgId };
}

async function csrfFor(sid: string): Promise<string> {
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/csrf", headers: { cookie: sid } });
  return res.json().csrfToken as string;
}

describe.skipIf(!RUN)("organizations integration (live Postgres + Redis)", () => {
  let a: { sid: string; userId: string; orgId: string };
  let b: { sid: string; userId: string; orgId: string };

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });
    redis = new Redis(REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
    app = buildApp(env, { prisma, redis });
    await app.ready();
    a = await registerUser(emailA);
    b = await registerUser(emailB);
  });

  afterAll(async () => {
    if (app) await app.close();
    if (prisma) {
      const ids = [a?.userId, b?.userId].filter(Boolean) as string[];
      const orgIds = [a?.orgId, b?.orgId].filter(Boolean) as string[];
      await prisma.auditLog.deleteMany({ where: { orgId: { in: orgIds } } });
      await prisma.membership.deleteMany({ where: { orgId: { in: orgIds } } });
      await prisma.user.deleteMany({ where: { id: { in: ids } } });
      await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
      await prisma.$disconnect();
    }
    if (redis) redis.disconnect();
  });

  it("GET /orgs returns only the caller's own org", async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/orgs", headers: { cookie: a.sid } });
    expect(res.statusCode).toBe(200);
    const orgs = res.json().organizations as Array<{ id: string; role: string }>;
    expect(orgs).toHaveLength(1);
    expect(orgs[0]!.id).toBe(a.orgId);
    expect(orgs[0]!.role).toBe("OWNER");
  });

  it("reading another user's org is forbidden (403 CROSS_TENANT)", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/v1/orgs/${b.orgId}`,
      headers: { cookie: a.sid },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("CROSS_TENANT");
  });

  it("adds an existing user by email as MEMBER (201); unknown → 404; duplicate → 409", async () => {
    const csrf = await csrfFor(a.sid);
    const add = await app.inject({
      method: "POST",
      url: `/api/v1/orgs/${a.orgId}/members`,
      headers: { cookie: a.sid, "x-csrf-token": csrf },
      payload: { email: emailB },
    });
    expect(add.statusCode).toBe(201);
    expect(add.json().role).toBe("MEMBER");

    const unknown = await app.inject({
      method: "POST",
      url: `/api/v1/orgs/${a.orgId}/members`,
      headers: { cookie: a.sid, "x-csrf-token": csrf },
      payload: { email: `nobody-${stamp}@example.com` },
    });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json().error.code).toBe("USER_NOT_FOUND");

    const dup = await app.inject({
      method: "POST",
      url: `/api/v1/orgs/${a.orgId}/members`,
      headers: { cookie: a.sid, "x-csrf-token": csrf },
      payload: { email: emailB },
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe("ALREADY_EXISTS");
  });

  it("a MEMBER cannot rename the org (403), but can after promotion to ADMIN", async () => {
    const csrfB = await csrfFor(b.sid);
    const denied = await app.inject({
      method: "PATCH",
      url: `/api/v1/orgs/${a.orgId}`,
      headers: { cookie: b.sid, "x-csrf-token": csrfB },
      payload: { name: "Renamed by member" },
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error.code).toBe("FORBIDDEN");

    const csrfA = await csrfFor(a.sid);
    const promote = await app.inject({
      method: "PATCH",
      url: `/api/v1/orgs/${a.orgId}/members/${b.userId}`,
      headers: { cookie: a.sid, "x-csrf-token": csrfA },
      payload: { role: "ADMIN" },
    });
    expect(promote.statusCode).toBe(200);
    expect(promote.json().role).toBe("ADMIN");

    const renamed = await app.inject({
      method: "PATCH",
      url: `/api/v1/orgs/${a.orgId}`,
      headers: { cookie: b.sid, "x-csrf-token": csrfB },
      payload: { name: "Renamed by admin" },
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json().name).toBe("Renamed by admin");
  });

  it("cannot demote the last OWNER (409 CONFLICT)", async () => {
    const csrfB = await csrfFor(b.sid);
    const res = await app.inject({
      method: "PATCH",
      url: `/api/v1/orgs/${a.orgId}/members/${a.userId}`,
      headers: { cookie: b.sid, "x-csrf-token": csrfB },
      payload: { role: "MEMBER" },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("CONFLICT");
  });

  it("mutating without a CSRF token is rejected (403)", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/v1/orgs/${a.orgId}/members`,
      headers: { cookie: a.sid },
      payload: { email: emailB },
    });
    expect(res.statusCode).toBe(403);
  });
});
