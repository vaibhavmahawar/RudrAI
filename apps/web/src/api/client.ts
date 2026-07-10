import type { ErrorEnvelope, FieldIssue } from "./types.js";

// Same-origin base: the Vite dev proxy forwards /api → the gateway (Level 15 §6), so the
// session cookie is first-party and no CORS dance is needed. Override with VITE_API_BASE_URL.
const BASE = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

/** Error carrying the canonical `code` + optional field issues (Level 6 §2). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: FieldIssue[];

  constructor(status: number, envelope?: ErrorEnvelope) {
    super(envelope?.error.message ?? `Request failed (${status})`);
    this.name = "ApiError";
    this.status = status;
    this.code = envelope?.error.code ?? "INTERNAL";
    this.details = envelope?.error.details;
  }

  /** Maps `details` into a `{ field: issue }` object for inline form errors. */
  fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const d of this.details ?? []) out[d.field] = d.issue;
    return out;
  }
}

// CSRF token is fetched lazily and cached in memory; cleared on any auth transition so a
// stale token from a previous session is never reused (Level 7 §10).
let csrfToken: string | null = null;

export function clearCsrfToken(): void {
  csrfToken = null;
}

async function getCsrfToken(): Promise<string> {
  if (csrfToken) return csrfToken;
  const res = await fetch(`${BASE}/auth/csrf`, { method: "POST", credentials: "include" });
  if (!res.ok) throw new ApiError(res.status, await safeJson(res));
  const data = (await res.json()) as { csrfToken: string };
  csrfToken = data.csrfToken;
  return csrfToken;
}

async function safeJson(res: Response): Promise<ErrorEnvelope | undefined> {
  try {
    return (await res.json()) as ErrorEnvelope;
  } catch {
    return undefined;
  }
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  /** Attach an X-CSRF-Token header (required for authenticated mutations). */
  csrf?: boolean;
}

export async function apiFetch<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  if (opts.csrf) headers["x-csrf-token"] = await getCsrfToken();

  const res = await fetch(`${BASE}${path}`, {
    method: opts.method ?? "GET",
    headers,
    body,
    credentials: "include",
  });

  if (res.status === 204) return undefined as T;
  const payload = await res.text();
  const json = payload ? (JSON.parse(payload) as unknown) : undefined;
  if (!res.ok) throw new ApiError(res.status, json as ErrorEnvelope | undefined);
  return json as T;
}

/**
 * Fetch a binary response (session cookie included) and trigger a browser download. Used for the
 * project .zip export, which `apiFetch` can't handle (it parses every body as JSON).
 */
export async function apiDownload(path: string, filename: string): Promise<void> {
  const res = await fetch(`${BASE}${path}`, { method: "GET", credentials: "include" });
  if (!res.ok) throw new ApiError(res.status, await safeJson(res));
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}
