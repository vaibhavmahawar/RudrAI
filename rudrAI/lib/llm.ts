import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";

export type ProviderId =
  | "google"
  | "groq"
  | "ollama"
  | "openai"
  | "anthropic";

export type ApiKeys = Record<string, string>;

// Provider selection: explicit LLM_PROVIDER wins; otherwise prefer Google when a
// Gemini key is present (higher free-tier limits than Groq), else Groq.
// Set LLM_PROVIDER=ollama to run fully local via an installed Ollama server.
export const LLM_PROVIDER =
  process.env.LLM_PROVIDER ?? (process.env.GEMINI_API_KEY ? "google" : "groq");

const PROVIDER_IDS: ProviderId[] = [
  "google",
  "groq",
  "ollama",
  "openai",
  "anthropic",
];

function isProviderId(p: unknown): p is ProviderId {
  return typeof p === "string" && PROVIDER_IDS.includes(p as ProviderId);
}

// The default provider, falling back to Groq if LLM_PROVIDER is malformed.
export const DEFAULT_PROVIDER: ProviderId = isProviderId(LLM_PROVIDER)
  ? LLM_PROVIDER
  : "groq";

// A UI/request-supplied provider override is honored only when valid; otherwise
// we fall back to the server default so a stale client value never breaks a run.
export function resolveProvider(p?: string): ProviderId {
  return isProviderId(p) ? p : DEFAULT_PROVIDER;
}

const groq = createOpenAI({
  apiKey: process.env.GROQ_API_KEY,
  baseURL: process.env.GROQ_BASE_URL ?? "https://api.groq.com/openai/v1",
});

const google = createGoogleGenerativeAI({
  apiKey: process.env.GEMINI_API_KEY,
});

const openai = createOpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

const anthropic = createAnthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

// Ollama exposes an OpenAI-compatible API. No real key is needed; the SDK just
// requires a non-empty string. Runs entirely on the local machine.
const ollama = createOpenAI({
  apiKey: "ollama",
  baseURL: process.env.OLLAMA_BASE_URL ?? "http://localhost:11434/v1",
});

// Only honor a CODING_MODEL/PLANNING_MODEL override when it matches the active
// provider's naming, so leftover model names from another provider don't break
// the run when switching providers.
function pick(
  envVal: string | undefined,
  mustInclude: string,
  fallback: string,
): string {
  return envVal && envVal.includes(mustInclude) ? envVal : fallback;
}

function byokKey(provider: ProviderId, apiKeys?: ApiKeys): string | undefined {
  const key = apiKeys?.[provider]?.trim();
  return key || undefined;
}

// Resolve the concrete model id used for a given role + provider. Exposed so the
// chat route can report the exact model in usage metadata.
export function codingModelId(provider?: string): string {
  const p = resolveProvider(provider);
  if (p === "ollama") return process.env.OLLAMA_CODING_MODEL ?? "qwen2.5:7b";
  if (p === "google")
    return pick(process.env.CODING_MODEL, "gemini", "gemini-flash-lite-latest");
  if (p === "openai")
    return pick(process.env.CODING_MODEL, "gpt-4", "gpt-4o");
  if (p === "anthropic")
    return pick(
      process.env.CODING_MODEL,
      "claude",
      "claude-sonnet-4-20250514",
    );
  return process.env.CODING_MODEL ?? "openai/gpt-oss-120b";
}

export function planningModelId(provider?: string): string {
  const p = resolveProvider(provider);
  if (p === "ollama")
    return process.env.OLLAMA_PLANNING_MODEL ?? "llama3.2:latest";
  if (p === "google")
    return pick(
      process.env.PLANNING_MODEL,
      "gemini",
      "gemini-flash-lite-latest",
    );
  if (p === "openai")
    return pick(process.env.PLANNING_MODEL, "gpt-4", "gpt-4o-mini");
  if (p === "anthropic")
    return pick(
      process.env.PLANNING_MODEL,
      "claude",
      "claude-haiku-4-20250414",
    );
  return process.env.PLANNING_MODEL ?? "openai/gpt-oss-20b";
}

function resolveModel(
  provider: ProviderId,
  id: string,
  apiKeys?: ApiKeys,
) {
  const key = byokKey(provider, apiKeys);

  switch (provider) {
    case "ollama":
      return ollama.chat(id);
    case "google": {
      const client = key
        ? createGoogleGenerativeAI({ apiKey: key })
        : google;
      return client(id);
    }
    case "openai": {
      const client = key ? createOpenAI({ apiKey: key }) : openai;
      return client.chat(id);
    }
    case "anthropic": {
      const client = key ? createAnthropic({ apiKey: key }) : anthropic;
      return client(id);
    }
    case "groq": {
      const client = key
        ? createOpenAI({
            apiKey: key,
            baseURL:
              process.env.GROQ_BASE_URL ?? "https://api.groq.com/openai/v1",
          })
        : groq;
      return client.chat(id);
    }
  }
}

// Groq exposes an OpenAI-compatible Chat Completions endpoint, so we force
// `.chat()` (the provider default targets the Responses API, which Groq lacks).
// When apiKeys contains a key for the active provider, a fresh client is created
// for that request (BYOK) instead of using the env-configured instance.
export function codingModel(provider?: string, apiKeys?: ApiKeys) {
  const p = resolveProvider(provider);
  return resolveModel(p, codingModelId(p), apiKeys);
}

export function planningModel(provider?: string, apiKeys?: ApiKeys) {
  const p = resolveProvider(provider);
  return resolveModel(p, planningModelId(p), apiKeys);
}

const PROVIDER_LABELS: Record<ProviderId, string> = {
  google: "Gemini",
  groq: "Groq",
  ollama: "Ollama (local)",
  openai: "OpenAI",
  anthropic: "Anthropic",
};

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

// Providers offered in the UI switcher. `hasServerKey` tells the client whether
// the server already has a usable key for this provider; when false, the user
// must supply their own key (BYOK) before this provider can be used. `available`
// stays true for every provider so any of them is selectable in the UI — the
// client decides readiness as (hasServerKey OR user-supplied BYOK key).
export function availableProviders() {
  return PROVIDER_IDS.map((id) => ({
    id,
    label: PROVIDER_LABELS[id],
    hasServerKey: hasServerKey(id),
    available: true,
  }));
}

// Approximate public pricing in USD per 1M tokens (input / output). Used only to
// give the user a rough, real-time cost signal — not billing-accurate. Matched
// by substring so model version suffixes still resolve. More specific patterns
// must appear before broader ones.
const PRICING: { match: string; in: number; out: number }[] = [
  { match: "gemini-flash-lite", in: 0.1, out: 0.4 },
  { match: "gemini", in: 0.3, out: 2.5 },
  { match: "gpt-4o-mini", in: 0.15, out: 0.6 },
  { match: "gpt-4o", in: 2.5, out: 10 },
  { match: "gpt-4", in: 30, out: 60 },
  { match: "claude-haiku-4", in: 0.8, out: 4 },
  { match: "claude-sonnet-4", in: 3, out: 15 },
  { match: "claude-3-5-haiku", in: 0.8, out: 4 },
  { match: "claude-3-5-sonnet", in: 3, out: 15 },
  { match: "claude-3-opus", in: 15, out: 75 },
  { match: "claude", in: 3, out: 15 },
  { match: "gpt-oss-120b", in: 0.15, out: 0.75 },
  { match: "gpt-oss-20b", in: 0.1, out: 0.5 },
  { match: "llama-3.3-70b", in: 0.59, out: 0.79 },
  { match: "llama", in: 0.05, out: 0.08 },
];

// Local Ollama models cost nothing to run.
export function estimateCostUsd(
  modelId: string,
  inputTokens = 0,
  outputTokens = 0,
  provider?: string,
): number {
  if (resolveProvider(provider) === "ollama") return 0;
  const row = PRICING.find((r) => modelId.includes(r.match));
  if (!row) return 0;
  return (inputTokens / 1e6) * row.in + (outputTokens / 1e6) * row.out;
}
