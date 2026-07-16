import type { ProviderId, ApiKeys } from "./llm";

const DEMO_LIMIT = Number(process.env.DEMO_LIMIT ?? 5);
const WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours

type UsageEntry = { count: number; resetAt: number };

// In-memory rate limiter keyed by IP. Resets on server restart which is fine for
// a demo — persistent tracking would require a DB write per request.
const usage = new Map<string, UsageEntry>();

/**
 * Demo mode is OPT-IN via DEMO_MODE=true. It only applies to a public hosted
 * demo where you expose your own server key and want to cap free usage. When
 * unset (the default for self-hosting), server keys are used without any limit.
 */
export function demoEnabled(): boolean {
  return process.env.DEMO_MODE === "true";
}

function getClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  const real = req.headers.get("x-real-ip");
  if (real) return real;
  return "unknown";
}

// Prefer a stable per-user key (logged-in user id) so the limit follows the
// person, not their network. Falls back to IP for anonymous requests.
function identityKey(req: Request, userId?: string | null): string {
  return userId ? `u:${userId}` : `ip:${getClientIp(req)}`;
}

function hasServerKey(provider: ProviderId): boolean {
  switch (provider) {
    case "google":
      return !!process.env.GEMINI_API_KEY;
    case "groq":
      return !!process.env.GROQ_API_KEY;
    case "ollama":
      return !!process.env.OLLAMA_BASE_URL;
    case "openai":
      return !!process.env.OPENAI_API_KEY;
    case "anthropic":
      return !!process.env.ANTHROPIC_API_KEY;
  }
}

function windowEntry(ip: string): UsageEntry {
  const now = Date.now();
  let entry = usage.get(ip);
  if (!entry || now > entry.resetAt) {
    entry = { count: 0, resetAt: now + WINDOW_MS };
    usage.set(ip, entry);
  }
  return entry;
}

/**
 * Checks whether a request may proceed.
 * Returns null to allow, or a Response to send back if blocked.
 *
 * Rules:
 * - BYOK key for the active provider → always allow, never metered.
 * - Otherwise a server key is required.
 *   - If demo mode is off → allow (unlimited; self-hosting with your own key).
 *   - If demo mode is on:
 *       - `meter: true`  (a user-initiated build) → enforce + increment the limit.
 *       - `meter: false` (internal follow-ups: plan, review, auto-fix) → allow
 *         without counting, so one build doesn't burn multiple prompts.
 * - No key anywhere → block and ask the user to add one.
 */
export function checkDemoLimit(
  req: Request,
  provider: ProviderId,
  apiKeys?: ApiKeys,
  opts?: { meter?: boolean; userId?: string | null },
): Response | null {
  // BYOK users are never rate-limited.
  const userKey = apiKeys?.[provider]?.trim();
  if (userKey) return null;

  // Ollama is local and keyless.
  if (provider === "ollama") return null;

  if (!hasServerKey(provider)) {
    return new Response(
      JSON.stringify({
        error: "no_api_key",
        message: `No API key available for ${provider}. Add your own key in Settings → Bring Your Own Key.`,
      }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }

  // Server has a key. Only meter it when demo mode is explicitly enabled.
  if (!demoEnabled()) return null;

  const meter = opts?.meter ?? true;

  // Internal follow-ups (plan, review, auto-fix) are never blocked or counted,
  // so an in-progress build always finishes even if it crosses the limit.
  if (!meter) return null;

  const entry = windowEntry(identityKey(req, opts?.userId));

  if (entry.count >= DEMO_LIMIT) {
    return new Response(
      JSON.stringify({
        error: "demo_limit_reached",
        message: `You've used all ${DEMO_LIMIT} free demo prompts. Add your own API key to keep building, run RudrAI on your machine, or contribute to the project.`,
        used: entry.count,
        limit: DEMO_LIMIT,
        remaining: 0,
      }),
      { status: 429, headers: { "Content-Type": "application/json" } },
    );
  }

  entry.count += 1;
  return null;
}

/** Current demo usage for the caller (per-user when logged in), for the UI. */
export function getDemoUsage(
  req: Request,
  userId?: string | null,
): {
  enabled: boolean;
  used: number;
  limit: number;
  remaining: number;
} {
  const enabled = demoEnabled();
  if (!enabled) {
    return { enabled, used: 0, limit: DEMO_LIMIT, remaining: DEMO_LIMIT };
  }
  const entry = windowEntry(identityKey(req, userId));
  return {
    enabled,
    used: entry.count,
    limit: DEMO_LIMIT,
    remaining: Math.max(0, DEMO_LIMIT - entry.count),
  };
}
