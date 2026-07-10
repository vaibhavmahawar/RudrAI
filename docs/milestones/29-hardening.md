# Milestone 29 — Hardening

| | |
|---|---|
| **Milestone** | 29 — Hardening |
| **Status** | Implemented |
| **Estimated effort** | 2–3 days |
| **Depends on** | [28](28-deployment.md) |
| **Levels referenced** | [3](../architecture/level-3-config.md), [6](../architecture/level-6-api.md §2), [7](../architecture/level-7-auth.md), Level 13 |

> Production hardening for the public gateway: a **global rate limit** (on top of the strict auth
> limit), **security response headers** (nosniff / frame-deny / CSP / HSTS), a **request body-size
> limit**, canonical error envelopes for 404/413/429, a **perf-budget** log hook, and edge (Caddy)
> security headers for the SPA. No new dependencies.

---

## 1. Goal
- Reduce the platform's attack surface and make abuse/regressions observable, without changing
  product behavior or adding libraries.

## 2. Design decisions
- **D1 — Global + targeted rate limits.** Auth (`/register`, `/login`) keep their strict limit; a
  generous **global** limit (default 300/min/IP, Redis-backed) now covers every other route.
  `/health` and `/ready` are allow-listed so container healthchecks (and offline unit tests) never
  touch Redis.
- **D2 — Security headers via a hook, not a new library.** `@fastify/helmet` would need a network
  install (unavailable here), so a tiny `onSend` hook sets the same essential headers:
  `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Cross-Origin-Opener-Policy`,
  `Cross-Origin-Resource-Policy`, a locked-down `Content-Security-Policy` (the API serves JSON only),
  and `Strict-Transport-Security` **in production**. `X-Powered-By` is stripped.
- **D3 — Body-size limit.** Fastify `bodyLimit` (default 1 MiB) caps request payloads; oversize
  bodies return a canonical `413` envelope instead of a raw Fastify error.
- **D4 — Canonical 404/413.** A `setNotFoundHandler` and a 413 branch in the error handler keep every
  client-visible failure in the `{ error: { code, message, requestId } }` shape (Level 6 §2).
- **D5 — Perf budget as observability, not enforcement.** An `onResponse` hook logs a warning when a
  request exceeds `PERF_BUDGET_MS` (default 1500 ms). It never blocks; it surfaces regressions in
  logs so budgets can be tracked. Target p95s are documented below.
- **D6 — Edge headers too.** The Caddy edge adds the same headers (plus a SPA-appropriate CSP and
  HSTS) for static assets it serves directly.
- **D7 — Config stays twelve-factor.** New tunables are optional env vars (use-site defaults), so no
  existing config literal or deployment needs to change.

## 3. Functional requirements
- FR-1 A global per-IP rate limit protects all non-allowlisted routes; auth stays stricter.
- FR-2 Security headers on every gateway response; HSTS only in production.
- FR-3 Oversize request bodies rejected with a `413` canonical envelope.
- FR-4 Unknown routes return a `404` canonical envelope.
- FR-5 Requests slower than the budget are logged (method, url, ms).
- FR-6 The edge serves the SPA with security headers + CSP.

## 4. Non-functional requirements
- No new dependencies. Existing tests stay green (health/ready are rate-limit-exempt and dep-free).
  Secrets/errors never leak in envelopes.

## 5. Perf budgets (targets, single node)
| Surface | Budget (p95) |
|---|---|
| Auth (login/register) | < 400 ms |
| Simple reads (lists, dashboard) | < 300 ms |
| Graph traversals (cached) | < 250 ms |
| Run start (excludes model latency) | < 500 ms |
| Request body | ≤ 1 MiB |

## 6. Files to create / change
`config/env.ts`, `plugins/security-headers.ts` (new), `plugins/perf-budget.ts` (new),
`plugins/error-handler.ts` (413 + notFound), `app.ts`, `app.security.test.ts` (new),
`infra/compose/Caddyfile`, `.env.example`, `.env.prod.example`, `docs/milestones/README.md`.

## 7. Backend
Cross-cutting plugins + config only; no domain/service logic changes.

## 8. Frontend
None (edge headers only).

## 9. AI
None.

## 10. Acceptance criteria
- [x] Global rate limit active; `/health` + `/ready` exempt; auth limit intact.
- [x] Security headers present on all responses; HSTS in production only; `X-Powered-By` absent.
- [x] `bodyLimit` enforced; 413 and 404 return canonical envelopes.
- [x] Perf-budget hook logs slow requests.
- [x] Caddy adds SPA security headers.

## 11. Manual testing
`ab`/`hey` a route past the limit → `429` with `{error.code: RATE_LIMITED}`. `curl -I` the gateway →
security headers. POST a >1 MiB body → `413`. Hit an unknown path → `404` canonical envelope.

## 12. Definition of Done
- [x] Gateway typecheck + lint + unit tests green (incl. new security tests).
- [x] Roadmap updated.

## 13. Rollback
Remove the two plugins + their `buildApp` wiring and the env fields; revert the error-handler and
Caddyfile additions. No data or schema impact.
