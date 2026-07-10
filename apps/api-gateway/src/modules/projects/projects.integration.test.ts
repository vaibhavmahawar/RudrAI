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
const emailA = `proj-a-${stamp}@example.com`;
const emailB = `proj-b-${stamp}@example.com`;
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

describe.skipIf(!RUN)("projects integration (live Postgres + Redis)", () => {
  let a: { sid: string; userId: string; orgId: string };
  let b: { sid: string; userId: string; orgId: string };
  let projectId: string;
  let bProjectId: string;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });
    redis = new Redis(REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
    app = buildApp(env, { prisma, redis });
    await app.ready();
    a = await registerUser(emailA);
    b = await registerUser(emailB);
    // Add B into A's org as a MEMBER so we can assert MEMBER-can't-delete.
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
      await prisma.project.deleteMany({ where: { orgId: { in: orgIds } } });
      await prisma.membership.deleteMany({ where: { orgId: { in: orgIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
      await prisma.$disconnect();
    }
    if (redis) redis.disconnect();
  });

  it("creates a project (201) and lists it; slug collides → suffixed", async () => {
    const csrfA = await csrfFor(a.sid);
    const create = await app.inject({
      method: "POST",
      url: `/api/v1/orgs/${a.orgId}/projects`,
      headers: { cookie: a.sid, "x-csrf-token": csrfA },
      payload: { name: "Payments" },
    });
    expect(create.statusCode).toBe(201);
    expect(create.json().slug).toBe("payments");
    projectId = create.json().id;

    const dup = await app.inject({
      method: "POST",
      url: `/api/v1/orgs/${a.orgId}/projects`,
      headers: { cookie: a.sid, "x-csrf-token": csrfA },
      payload: { name: "Payments" },
    });
    expect(dup.statusCode).toBe(201);
    expect(dup.json().slug).toBe("payments-2");

    const list = await app.inject({
      method: "GET",
      url: `/api/v1/orgs/${a.orgId}/projects`,
      headers: { cookie: a.sid },
    });
    expect(list.json().projects).toHaveLength(2);
  });

  it("blocks reading a project in an org the caller isn't in (403)", async () => {
    const csrfB = await csrfFor(b.sid);
    const created = await app.inject({
      method: "POST",
      url: `/api/v1/orgs/${b.orgId}/projects`,
      headers: { cookie: b.sid, "x-csrf-token": csrfB },
      payload: { name: "Secret" },
    });
    bProjectId = created.json().id;

    const res = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${bProjectId}`,
      headers: { cookie: a.sid },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("CROSS_TENANT");
  });

  it("MEMBER cannot delete (403); ADMIN/OWNER soft-deletes → vanishes from reads", async () => {
    const csrfB = await csrfFor(b.sid);
    const denied = await app.inject({
      method: "DELETE",
      url: `/api/v1/projects/${projectId}`,
      headers: { cookie: b.sid, "x-csrf-token": csrfB },
    });
    expect(denied.statusCode).toBe(403);

    const csrfA = await csrfFor(a.sid);
    const del = await app.inject({
      method: "DELETE",
      url: `/api/v1/projects/${projectId}`,
      headers: { cookie: a.sid, "x-csrf-token": csrfA },
    });
    expect(del.statusCode).toBe(204);

    const get = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}`,
      headers: { cookie: a.sid },
    });
    expect(get.statusCode).toBe(404);

    // Row persists with deletedAt set (soft delete).
    const row = await prisma.project.findUnique({ where: { id: projectId } });
    expect(row?.deletedAt).not.toBeNull();
  });

  it("validates input (422 on too-short name)", async () => {
    const csrfA = await csrfFor(a.sid);
    const res = await app.inject({
      method: "POST",
      url: `/api/v1/orgs/${a.orgId}/projects`,
      headers: { cookie: a.sid, "x-csrf-token": csrfA },
      payload: { name: "x" },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe("VALIDATION_FAILED");
  });
});
