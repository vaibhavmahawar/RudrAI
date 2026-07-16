import { createOpenAI } from "@ai-sdk/openai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";

export type ProviderId = "google" | "groq" | "ollama";

// Provider selection: explicit LLM_PROVIDER wins; otherwise prefer Google when a
// Gemini key is present (higher free-tier limits than Groq), else Groq.
// Set LLM_PROVIDER=ollama to run fully local via an installed Ollama server.
export const LLM_PROVIDER =
  process.env.LLM_PROVIDER ?? (process.env.GEMINI_API_KEY ? "google" : "groq");

function isProviderId(p: unknown): p is ProviderId {
  return p === "google" || p === "groq" || p === "ollama";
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

// Ollama exposes an OpenAI-compatible API. No real key is needed; the SDK just
// requires a non-empty string. Runs entirely on the local machine.
const ollama = createOpenAI({
  apiKey: "ollama",
  baseURL: process.env.OLLAMA_BASE_URL ?? "http://localhost:11434/v1",
});

// Only honor a CODING_MODEL/PLANNING_MODEL override when it matches the active
// provider's naming, so leftover Groq model names don't break Google (and vice
// versa) when switching providers.
function pick(
  envVal: string | undefined,
  mustInclude: string,
  fallback: string,
): string {
  return envVal && envVal.includes(mustInclude) ? envVal : fallback;
}

// Resolve the concrete model id used for a given role + provider. Exposed so the
// chat route can report the exact model in usage metadata.
export function codingModelId(provider?: string): string {
  const p = resolveProvider(provider);
  if (p === "ollama") return process.env.OLLAMA_CODING_MODEL ?? "qwen2.5:7b";
  if (p === "google")
    return pick(process.env.CODING_MODEL, "gemini", "gemini-flash-lite-latest");
  return process.env.CODING_MODEL ?? "openai/gpt-oss-120b";
}

export function planningModelId(provider?: string): string {
  const p = resolveProvider(provider);
  if (p === "ollama") return process.env.OLLAMA_PLANNING_MODEL ?? "llama3.2:latest";
  if (p === "google")
    return pick(process.env.PLANNING_MODEL, "gemini", "gemini-flash-lite-latest");
  return process.env.PLANNING_MODEL ?? "openai/gpt-oss-20b";
}

// Groq exposes an OpenAI-compatible Chat Completions endpoint, so we force
// `.chat()` (the provider default targets the Responses API, which Groq lacks).
export function codingModel(provider?: string) {
  const p = resolveProvider(provider);
  const id = codingModelId(p);
  if (p === "ollama") return ollama.chat(id);
  if (p === "google") return google(id);
  return groq.chat(id);
}

export function planningModel(provider?: string) {
  const p = resolveProvider(provider);
  const id = planningModelId(p);
  if (p === "ollama") return ollama.chat(id);
  if (p === "google") return google(id);
  return groq.chat(id);
}

// Providers offered in the UI switcher, with availability derived from which
// credentials/endpoints are configured on the server.
export function availableProviders() {
  return [
    { id: "google" as const, label: "Gemini", available: !!process.env.GEMINI_API_KEY },
    { id: "groq" as const, label: "Groq", available: !!process.env.GROQ_API_KEY },
    { id: "ollama" as const, label: "Ollama (local)", available: !!process.env.OLLAMA_BASE_URL },
  ];
}

// Approximate public pricing in USD per 1M tokens (input / output). Used only to
// give the user a rough, real-time cost signal — not billing-accurate. Matched
// by substring so model version suffixes still resolve.
const PRICING: { match: string; in: number; out: number }[] = [
  { match: "gemini-flash-lite", in: 0.1, out: 0.4 },
  { match: "gemini", in: 0.3, out: 2.5 },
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
