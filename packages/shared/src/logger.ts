/**
 * Minimal structured JSON logger with secret redaction (Level 13 §6).
 * Not a full logging framework — a thin, dependency-free base used by all TS services.
 */
export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const REDACT_KEYS = [
  "password",
  "passwordHash",
  "token",
  "accessToken",
  "encryptedToken",
  "secret",
  "sessionSecret",
  "authorization",
  "apiKey",
];

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = REDACT_KEYS.includes(k) ? "[REDACTED]" : redact(v);
    }
    return out;
  }
  return value;
}

export interface Logger {
  debug(msg: string, meta?: Record<string, unknown>): void;
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
  child(bindings: Record<string, unknown>): Logger;
}

export function createLogger(
  service: string,
  minLevel: LogLevel = "info",
  bindings: Record<string, unknown> = {},
): Logger {
  function log(level: LogLevel, msg: string, meta?: Record<string, unknown>): void {
    if (LEVEL_ORDER[level] < LEVEL_ORDER[minLevel]) return;
    const line = {
      ts: new Date().toISOString(),
      level,
      service,
      msg,
      ...bindings,
      ...(meta ? (redact(meta) as Record<string, unknown>) : {}),
    };
    // eslint-disable-next-line no-console
    (level === "error" ? console.error : console.log)(JSON.stringify(line));
  }

  return {
    debug: (m, meta) => log("debug", m, meta),
    info: (m, meta) => log("info", m, meta),
    warn: (m, meta) => log("warn", m, meta),
    error: (m, meta) => log("error", m, meta),
    child: (extra) => createLogger(service, minLevel, { ...bindings, ...extra }),
  };
}
