import { afterAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "@rudra/db";
import type Redis from "ioredis";
import { buildApp } from "./app.js";
import type { Env } from "./config/env.js";

const env: Env = {
  NODE_ENV: "test",
  LOG_LEVEL: "error",
  MCP_RUNTIME_PORT: 4100,
  DATABASE_URL: "postgresql://x:y@localhost:5432/z",
  REDIS_URL: "redis://localhost:6379",
  INTERNAL_TOKEN: "test-internal-token",
  WORKSPACE_ROOT: ".rudra-workspaces",
  INTEGRATION_ENC_KEY: "test-integration-encryption-key",
  PROC_ALLOWLIST: "node",
  PREVIEW_PUBLIC_HOST: "localhost",
  PREVIEW_BIND_HOST: "127.0.0.1",
};

// Discovery + auth need neither Postgres nor Redis; stub them so buildApp opens no sockets.
const app = buildApp(env, {
  prisma: {} as unknown as PrismaClient,
  redis: {} as unknown as Redis,
  events: { async emit() {} },
});

afterAll(async () => {
  await app.close();
});

describe("mcp-runtime app", () => {
  it("health is open", async () => {
    const res = await app.inject({ method: "GET", url: "/internal/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json().service).toBe("mcp-runtime");
  });

  it("rejects tool discovery without the internal token", async () => {
    const res = await app.inject({ method: "GET", url: "/internal/tools" });
    expect(res.statusCode).toBe(401);
  });

  it("lists the built-in mock tools with the token", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/internal/tools",
      headers: { "x-internal-token": "test-internal-token" },
    });
    expect(res.statusCode).toBe(200);
    const names = (res.json().tools as { name: string }[]).map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["mock.echo", "mock.sleep", "mock.boom"]));
  });

  it("rejects execution without the internal token", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/internal/tools/run",
      payload: { runStepId: "s1", toolName: "mock.echo", input: {}, permissions: [] },
    });
    expect(res.statusCode).toBe(401);
  });
});
