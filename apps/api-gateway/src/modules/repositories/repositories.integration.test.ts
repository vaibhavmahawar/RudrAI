import { afterAll, beforeAll, describe, expect, it } from "vitest";
import Redis from "ioredis";
import type { FastifyInstance } from "fastify";
import { PrismaClient } from "@rudra/db";
import { buildApp } from "../../app.js";
import type { Env } from "../../config/env.js";
import { GitHubApiError, type GitHubClient } from "../../lib/github.js";

/** Offline GitHub client: metadata for acme/api, 404 otherwise. */
const fakeGitHub: GitHubClient = {
  async getRepo(owner, repo) {
    if (owner === "acme" && repo === "api") {
      return { fullName: "acme/api", defaultBranch: "trunk", private: false, externalId: "999" };
    }
    throw new GitHubApiError(404, "not found");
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
const emailA = `repo-a-${stamp}@example.com`;
const emailB = `repo-b-${stamp}@example.com`;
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

describe.skipIf(!RUN)("repositories integration (live Postgres + Redis)", () => {
  let a: { sid: string; userId: string; orgId: string };
  let b: { sid: string; userId: string; orgId: string };
  let projectId: string;
  let repositoryId: string;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });
    redis = new Redis(REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
    app = buildApp(env, { prisma, redis, github: fakeGitHub });
    await app.ready();
    a = await registerUser(emailA);
    b = await registerUser(emailB);
    projectId = await createProject(a.sid, a.orgId, "Repo Host");
  });

  afterAll(async () => {
    if (app) await app.close();
    if (prisma) {
      const orgIds = [a?.orgId, b?.orgId].filter(Boolean) as string[];
      const userIds = [a?.userId, b?.userId].filter(Boolean) as string[];
      await prisma.auditLog.deleteMany({ where: { orgId: { in: orgIds } } });
      await prisma.integration.deleteMany({ where: { project: { orgId: { in: orgIds } } } });
      await prisma.repository.deleteMany({ where: { project: { orgId: { in: orgIds } } } });
      await prisma.project.deleteMany({ where: { orgId: { in: orgIds } } });
      await prisma.membership.deleteMany({ where: { orgId: { in: orgIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
      await prisma.$disconnect();
    }
    if (redis) redis.disconnect();
  });

  it("connects a repo (201, externalId derived); duplicate → 409; bad url → 422", async () => {
    const csrf = await csrfFor(a.sid);
    const create = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/repositories`,
      headers: { cookie: a.sid, "x-csrf-token": csrf },
      payload: { url: "https://github.com/acme/api" },
    });
    expect(create.statusCode).toBe(201);
    expect(create.json().externalId).toBe("acme/api");
    repositoryId = create.json().id;

    const dup = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/repositories`,
      headers: { cookie: a.sid, "x-csrf-token": csrf },
      payload: { url: "https://github.com/acme/api" },
    });
    expect(dup.statusCode).toBe(409);

    const bad = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/repositories`,
      headers: { cookie: a.sid, "x-csrf-token": csrf },
      payload: { url: "not-a-url" },
    });
    expect(bad.statusCode).toBe(422);
  });

  it("blocks listing repos in another org's project (403 CROSS_TENANT)", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/repositories`,
      headers: { cookie: b.sid },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("CROSS_TENANT");
  });

  it("validate → 409 without token, then 200 with token (branch refreshed, lastSyncedAt set)", async () => {
    const csrf = await csrfFor(a.sid);

    const noToken = await app.inject({
      method: "POST",
      url: `/api/v1/repositories/${repositoryId}/validate`,
      headers: { cookie: a.sid, "x-csrf-token": csrf },
    });
    expect(noToken.statusCode).toBe(409);

    await app.inject({
      method: "PUT",
      url: `/api/v1/projects/${projectId}/integrations/GITHUB`,
      headers: { cookie: a.sid, "x-csrf-token": csrf },
      payload: { token: "ghp_integration_token" },
    });

    const ok = await app.inject({
      method: "POST",
      url: `/api/v1/repositories/${repositoryId}/validate`,
      headers: { cookie: a.sid, "x-csrf-token": csrf },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().github).toEqual({ fullName: "acme/api", defaultBranch: "trunk", private: false });

    const row = await prisma.repository.findUnique({ where: { id: repositoryId } });
    expect(row?.defaultBranch).toBe("trunk");
    expect(row?.lastSyncedAt).not.toBeNull();
  });

  it("MEMBER cannot disconnect (403); OWNER soft-deletes → gone from list", async () => {
    // Add B to A's org as a MEMBER.
    const csrfA = await csrfFor(a.sid);
    await app.inject({
      method: "POST",
      url: `/api/v1/orgs/${a.orgId}/members`,
      headers: { cookie: a.sid, "x-csrf-token": csrfA },
      payload: { email: emailB },
    });

    const csrfB = await csrfFor(b.sid);
    const denied = await app.inject({
      method: "DELETE",
      url: `/api/v1/repositories/${repositoryId}`,
      headers: { cookie: b.sid, "x-csrf-token": csrfB },
    });
    expect(denied.statusCode).toBe(403);

    const del = await app.inject({
      method: "DELETE",
      url: `/api/v1/repositories/${repositoryId}`,
      headers: { cookie: a.sid, "x-csrf-token": csrfA },
    });
    expect(del.statusCode).toBe(204);

    const list = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/repositories`,
      headers: { cookie: a.sid },
    });
    expect(list.json().repositories).toHaveLength(0);
    const row = await prisma.repository.findUnique({ where: { id: repositoryId } });
    expect(row?.deletedAt).not.toBeNull();
  });
});
