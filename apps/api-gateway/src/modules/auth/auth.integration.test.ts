import { afterAll, beforeAll, describe, expect, it } from "vitest";
import Redis from "ioredis";
import type { FastifyInstance } from "fastify";
import { PrismaClient } from "@rudra/db";
import { buildApp } from "../../app.js";
import type { Env } from "../../config/env.js";

/**
 * Runs against the live dev dependencies (compose.deps.yml). Gated behind RUN_INTEGRATION=1
 * so the default CI unit run stays hermetic. A future pass can swap the fixed URLs for
 * testcontainers (Level 14 §3).
 */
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

const email = `it-${Date.now()}@example.com`;
const password = "correct-horse-battery-staple";

let app: FastifyInstance;
let prisma: PrismaClient;
let redis: Redis;

/** Extracts the raw Set-Cookie header value for a given cookie name. */
function cookieHeader(res: { headers: Record<string, unknown> }, name: string): string | undefined {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  const match = list.find((c) => c.startsWith(`${name}=`));
  return match?.split(";")[0];
}

describe.skipIf(!RUN)("auth integration (live Postgres + Redis)", () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });
    redis = new Redis(REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
    app = buildApp(env, { prisma, redis });
    await app.ready();
  });

  afterAll(async () => {
    if (app) await app.close();
    if (prisma) {
      const user = await prisma.user.findUnique({ where: { email } });
      if (user) {
        await prisma.auditLog.deleteMany({ where: { actorUserId: user.id } });
        const memberships = await prisma.membership.findMany({ where: { userId: user.id } });
        await prisma.membership.deleteMany({ where: { userId: user.id } });
        await prisma.user.delete({ where: { id: user.id } });
        for (const m of memberships) {
          await prisma.organization.delete({ where: { id: m.orgId } }).catch(() => undefined);
        }
      }
      await prisma.auditLog.deleteMany({ where: { meta: { path: ["email"], equals: email } } });
      await prisma.$disconnect();
    }
    if (redis) redis.disconnect();
  });

  let sid: string | undefined;
  let csrf: string | undefined;

  it("registers a new account (201) and sets an httpOnly session cookie", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email, password, name: "Ada" },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().user.email).toBe(email);
    expect(res.json().memberships[0].role).toBe("OWNER");
    sid = cookieHeader(res, "rudra_sid");
    expect(sid).toBeDefined();
    const setCookie = res.headers["set-cookie"];
    const joined = Array.isArray(setCookie) ? setCookie.join(";") : String(setCookie);
    expect(joined.toLowerCase()).toContain("httponly");
  });

  it("re-registering the same email returns 409 ALREADY_EXISTS", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email, password },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("ALREADY_EXISTS");
  });

  it("GET /auth/me with the session cookie returns the user", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: sid! },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().user.email).toBe(email);
  });

  it("wrong password and unknown email both return a generic 401", async () => {
    const wrong = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email, password: "totally-wrong-pass" },
    });
    const unknown = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "ghost@example.com", password: "totally-wrong-pass" },
    });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json().error.code).toBe("UNAUTHENTICATED");
    expect(unknown.json().error.code).toBe("UNAUTHENTICATED");
  });

  it("logout without a CSRF token is rejected (403)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/logout",
      headers: { cookie: sid! },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("FORBIDDEN");
  });

  it("issues a CSRF token, then logout succeeds (204) and the session is invalidated", async () => {
    const csrfRes = await app.inject({
      method: "POST",
      url: "/api/v1/auth/csrf",
      headers: { cookie: sid! },
    });
    expect(csrfRes.statusCode).toBe(200);
    csrf = csrfRes.json().csrfToken as string;
    expect(csrf).toBeTruthy();

    const logout = await app.inject({
      method: "POST",
      url: "/api/v1/auth/logout",
      headers: { cookie: sid!, "x-csrf-token": csrf },
    });
    expect(logout.statusCode).toBe(204);

    const me = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: sid! },
    });
    expect(me.statusCode).toBe(401);
  });
});
