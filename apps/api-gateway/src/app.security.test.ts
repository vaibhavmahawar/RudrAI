import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import type { Env } from "./config/env.js";

const baseEnv: Env = {
  NODE_ENV: "test",
  LOG_LEVEL: "error",
  API_GATEWAY_PORT: 4000,
  DATABASE_URL: "postgresql://x:y@localhost:5432/z",
  REDIS_URL: "redis://localhost:6379",
  SESSION_SECRET: "test-session-secret-at-least-32chars",
  INTERNAL_TOKEN: "test-internal-token",
  SESSION_COOKIE_NAME: "rudra_sid",
  SESSION_TTL_SECONDS: 604800,
  WEB_ORIGIN: "http://localhost:5173",
  AUTH_RATE_LIMIT_MAX: 20,
  AUTH_RATE_LIMIT_WINDOW: "1 minute",
  INTEGRATION_ENC_KEY: "test-integration-encryption-key",
  AI_ENGINE_URL: "http://localhost:8000",
  EMBEDDING_MODEL: "mock",
  AGENT_MODEL: "mock",
  MCP_RUNTIME_URL: "http://localhost:4100",
};

// Health-prefixed routes are rate-limit-exempt, so these injects never touch Redis (mirrors
// app.test.ts). That keeps the suite offline while still exercising the security surface.
function make(env: Partial<Env> = {}) {
  return buildApp({ ...baseEnv, ...env });
}

describe("security headers", () => {
  it("sets baseline hardening headers on every response", async () => {
    const app = make();
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    expect(res.headers["cross-origin-opener-policy"]).toBe("same-origin");
    expect(res.headers["cross-origin-resource-policy"]).toBe("same-origin");
    expect(String(res.headers["content-security-policy"])).toContain("default-src 'none'");
    expect(res.headers["x-powered-by"]).toBeUndefined();
    await app.close();
  });

  it("omits HSTS outside production", async () => {
    const app = make();
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.headers["strict-transport-security"]).toBeUndefined();
    await app.close();
  });

  it("sets HSTS in production", async () => {
    const app = make({ NODE_ENV: "production" });
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(String(res.headers["strict-transport-security"])).toContain("max-age=");
    await app.close();
  });
});

describe("canonical failures", () => {
  it("returns a canonical 404 envelope for unknown routes (with security headers)", async () => {
    const app = make();
    // /health* is rate-exempt, so this unknown route reaches the not-found handler without Redis.
    const res = await app.inject({ method: "GET", url: "/health/does-not-exist" });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    await app.close();
  });
});

describe("body limit", () => {
  it("configures a 1 MiB default request body limit", async () => {
    const app = make();
    expect(app.initialConfig.bodyLimit).toBe(1_048_576);
    await app.close();
  });

  it("honors an explicit MAX_BODY_BYTES override", async () => {
    const app = make({ MAX_BODY_BYTES: 2048 });
    expect(app.initialConfig.bodyLimit).toBe(2048);
    await app.close();
  });
});
