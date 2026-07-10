import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import type { Env } from "./config/env.js";

const testEnv: Env = {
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

describe("api-gateway health", () => {
  it("GET /health returns ok", async () => {
    const app = buildApp(testEnv);
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok", service: "api-gateway" });
    await app.close();
  });
});
