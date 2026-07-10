import type { FastifyInstance } from "fastify";
import type { Env } from "../config/env.js";

/**
 * Baseline security response headers (Milestone 29). Applied via `onSend` so they land on every
 * response — success, error, and 404 alike. Kept dependency-free (no @fastify/helmet) on purpose.
 *
 * The gateway serves JSON only, so the CSP is maximally restrictive; the SPA (served by the Caddy
 * edge) gets its own, looser CSP. HSTS is production-only because dev/local runs over plain http.
 */
export function registerSecurityHeaders(app: FastifyInstance, env: Env): void {
  const isProd = env.NODE_ENV === "production";

  app.addHook("onSend", async (_request, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("X-DNS-Prefetch-Control", "off");
    reply.header("Cross-Origin-Opener-Policy", "same-origin");
    reply.header("Cross-Origin-Resource-Policy", "same-origin");
    reply.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    if (isProd) {
      reply.header("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
    }
    reply.removeHeader("X-Powered-By");
    return payload;
  });
}
