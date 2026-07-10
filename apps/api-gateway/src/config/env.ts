import { z } from "zod";

/**
 * Twelve-factor config: validated at boot, fails fast on missing/invalid values
 * (Level 3 §1). Never read process.env directly elsewhere — import `env` from here.
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  API_GATEWAY_PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  SESSION_SECRET: z.string().min(32),
  INTERNAL_TOKEN: z.string().min(1),
  // Auth/session tuning (Level 3 §4, Milestone 1). Cookies are Secure only outside dev
  // so the flow works over plain http on localhost.
  SESSION_COOKIE_NAME: z.string().min(1).default("rudra_sid"),
  SESSION_TTL_SECONDS: z.coerce.number().int().positive().default(60 * 60 * 24 * 7),
  // Comma-separated allowlist of browser origins permitted to send credentials.
  // In dev the SPA calls through the Vite proxy (same origin), so this is mostly
  // relevant for direct cross-origin access.
  WEB_ORIGIN: z.string().default("http://localhost:5173"),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  AUTH_RATE_LIMIT_WINDOW: z.string().min(1).default("1 minute"),
  // Hardening tunables (Milestone 29). Optional so existing configs/tests need no change; the
  // gateway applies sensible defaults at use-site. Global limit covers all non-auth, non-health
  // routes. MAX_BODY_BYTES caps request payloads; PERF_BUDGET_MS logs (never blocks) slow requests.
  GLOBAL_RATE_LIMIT_MAX: z.coerce.number().int().positive().optional(),
  GLOBAL_RATE_LIMIT_WINDOW: z.string().min(1).optional(),
  MAX_BODY_BYTES: z.coerce.number().int().positive().optional(),
  PERF_BUDGET_MS: z.coerce.number().int().positive().optional(),
  // Secret used to derive the AES-256-GCM key for integration tokens (Milestone 4).
  // Hashed to 32 bytes at use; rotating it invalidates all stored tokens.
  INTEGRATION_ENC_KEY: z.string().min(16),
  // Internal base URL of the Python ai-engine (Milestone 5). Reached over the Compose network;
  // never internet-facing. Calls carry INTERNAL_TOKEN via X-Internal-Token.
  AI_ENGINE_URL: z.string().url().default("http://localhost:8000"),
  // Internal base URL of the mcp-runtime (Preview/Run stage). Reached over the Compose network;
  // never internet-facing. Calls carry INTERNAL_TOKEN via X-Internal-Token.
  MCP_RUNTIME_URL: z.string().url().default("http://localhost:4100"),
  // Embedding model for semantic memory (Milestone 8). `mock` yields deterministic 1536-dim
  // vectors with no network, keeping the stack offline by default (Level 8 DB1/§5).
  EMBEDDING_MODEL: z.string().min(1).default("mock"),
  // Model id sent to ai-engine for run steps (Milestone 7+). The ai-engine maps this id to a
  // provider; `mock` keeps the stack offline. Set to a real model id (e.g. a Groq/OpenAI model)
  // to drive live completions.
  AGENT_MODEL: z.string().min(1).default("mock"),
  // Stronger model reserved for the code-writing roles (Architect/Backend/Frontend + the Fixer
  // repair step), where output quality matters most. Falls back to AGENT_MODEL when unset so a
  // single-model setup keeps working. Planning/review roles stay on AGENT_MODEL.
  CODING_MODEL: z.string().min(1).optional(),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid environment for api-gateway:\n${issues}`);
  }
  return parsed.data;
}
