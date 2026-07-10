# Milestone 1 — Authentication

| | |
|---|---|
| **Milestone** | 1 — Authentication |
| **Status** | Spec drafted |
| **Estimated effort** | 2–3 days |
| **Depends on** | [Milestone 0](00-foundation.md) |
| **Levels referenced** | [3](../architecture/level-3-tech-stack.md), [5](../db/level-5-database-design.md), [6](../api/level-6-api-contracts.md), [7](../frontend/level-7-frontend.md), [13](../architecture/level-13-observability.md), [14](../architecture/level-14-testing.md) |

> Real users can register, log in, and stay logged in via secure server-side sessions, and
> every auth action is audited. This is the gate that makes tenancy (Milestone 2+) possible.

---

## 1. Goal
Implement email/password authentication in `api-gateway`: register (creates user + first org),
login (argon2 verify → Redis-backed session cookie), logout, and `GET /auth/me`. Add CSRF
protection for cookie-based mutations and write auth events to `audit_logs`. Provide Login and
Register pages in `web` with route guards.

## 2. Functional requirements
- FR-1 `POST /auth/register` — create `User` (argon2 hash) + first `Organization` + `OWNER`
  `Membership` atomically; returns user + org (Level 6 §4.1).
- FR-2 `POST /auth/login` — verify credentials, create a session in Redis, set `httpOnly`
  `Secure` `SameSite=Lax` cookie.
- FR-3 `POST /auth/logout` — destroy the session + clear the cookie.
- FR-4 `GET /auth/me` — return current user + memberships (used by the frontend guard).
- FR-5 `POST /auth/csrf` — issue a CSRF token; mutating requests require `X-CSRF-Token`.
- FR-6 Web: Login + Register pages, `authStore`, route guards redirecting unauthenticated
  users to `/login` (Level 7 §4, §10).

## 3. Non-functional requirements
- **Security:** argon2id hashing; passwords never logged; sessions server-side (Redis, ADR-0003)
  with rolling TTL (7d); generic error on bad credentials (no user enumeration); rate-limit
  `/auth/login` and `/auth/register` (Redis, Level 6 §1); CSRF double-submit; cookie flags set.
- **Performance:** login p95 < 250ms (excl. argon2 cost factor, tuned to ~100–200ms).
- **Observability:** emit `audit_logs` for `user.registered`, `user.login`, `user.login_failed`,
  `user.logout` (Level 13 §4).
- **Validation:** email RFC + unique; password ≥ 12 chars; `422` with field errors on invalid.

## 4. Folder changes
`apps/api-gateway/src/modules/auth/` (new module, five-file contract, Level 4 §4);
`apps/api-gateway/src/plugins/{session.ts,rate-limit.ts}`;
`apps/web/src/pages/{login,register}/`, `apps/web/src/stores/authStore.ts`,
`apps/web/src/api/auth.ts`.

## 5. Files to create
- Backend: `auth.routes.ts`, `auth.controller.ts`, `auth.service.ts`, `auth.repository.ts`,
  `auth.schema.ts` (zod: RegisterRequest, LoginRequest); `plugins/session.ts` (Redis store),
  `lib/password.ts` (argon2 wrap), `lib/csrf.ts`.
- Frontend: `pages/login/LoginPage.tsx`, `pages/register/RegisterPage.tsx`,
  `stores/authStore.ts`, `api/auth.ts` (React Query hooks: `useLogin`, `useRegister`,
  `useLogout`, `useMe`), a route-guard wrapper.
- Contracts: add `auth/*` paths + `Register/Login` schemas to `openapi.public.yaml`.
- Tests: `auth.service.test.ts`, `auth.integration.test.ts`, `auth.e2e.spec.ts`.

## 6. Database changes
No schema change to `users/organizations/memberships` (created in M0). Add `audit_logs` table
(Level 5 §6.18) via migration `0001_audit_logs` if not already present. Sessions are **not** a
table (Redis).

## 7. Backend
`auth.routes` → `auth.controller` → `auth.service` → `auth.repository` (Level 4 §4):
- **register:** validate → `repository.createUserWithOrg` in a Prisma transaction → emit audit
  → return DTO. Duplicate email → `409 ALREADY_EXISTS`.
- **login:** fetch user by email → argon2 verify → `session.create(userId)` → set cookie →
  emit `user.login` (or `user.login_failed`). Bad creds → `401 UNAUTHENTICATED` (generic).
- **logout:** destroy session, clear cookie, emit audit.
- **me:** read session → return user + memberships or `401`.
- **csrf:** issue token bound to session.
Register `session` + `rate-limit` plugins (Redis) in `app.ts`.

## 8. Frontend
- `LoginPage`/`RegisterPage`: forms with inline validation mapping Level 6 error `code`s.
- `useMe()` bootstraps `authStore`; guard redirects unauthenticated users to `/login`;
  authenticated users hitting `/login` → `/dashboard`.
- CSRF interceptor attaches `X-CSRF-Token` to mutations (Level 7 §10).

## 9. AI
None.

## 10. Acceptance criteria
- [ ] Register creates user + org + OWNER membership atomically; re-registering same email → `409`.
- [ ] Login sets an `httpOnly`/`Secure`/`SameSite=Lax` cookie; `GET /auth/me` returns the user.
- [ ] Logout invalidates the session (subsequent `/auth/me` → `401`).
- [ ] Wrong password and unknown email return the **same** generic `401` (no enumeration).
- [ ] Mutating requests without a valid `X-CSRF-Token` are rejected.
- [ ] `/auth/login` + `/auth/register` are rate-limited (429 after threshold).
- [ ] Passwords are argon2id-hashed; never present in logs or responses.
- [ ] `audit_logs` rows written for register/login/login_failed/logout.
- [ ] Web: full register → login → see dashboard → logout flow works; guards enforce access.

## 11. Manual testing
1. Register a new account → land authenticated; check DB: user (hashed pw), org, membership.
2. Logout → confirm `/auth/me` → `401` and cookie cleared.
3. Login with correct creds → success; with wrong password → generic `401`.
4. Hit login 20× rapidly → `429` with `RateLimit-*` headers.
5. Inspect cookie flags in devtools; attempt a mutation without CSRF → rejected.
6. Query `audit_logs` → see the auth events.

## 12. Coding-agent prompt
> **Task:** Implement Milestone 1 (Authentication) for Rudra AI in `apps/api-gateway` and
> `apps/web`, per `docs/api/level-6-api-contracts.md` §3.1/§4.1 and `docs/architecture/
> level-3-tech-stack.md` (argon2, Redis sessions), following the Level 4 five-file module
> contract. **Rules:** sessions are server-side in Redis (ADR-0003), never JWT-in-localStorage;
> argon2id for hashing; cookies `httpOnly+Secure+SameSite=Lax`; generic auth errors (no user
> enumeration); CSRF double-submit on mutations; rate-limit auth routes via Redis; validate
> with zod → `422` field errors; emit `audit_logs` per Level 13 §4; never log passwords.
> **Create:** the `auth` module (routes/controller/service/repository/schema), `session` +
> `rate-limit` plugins, password + csrf libs, the `auth/*` OpenAPI paths, and the web Login/
> Register pages + `authStore` + guards + React Query hooks. **Tests:** unit (service, hashing),
> integration (register/login/logout/me against real Postgres+Redis via testcontainers, incl.
> the enumeration + CSRF + rate-limit negative cases), and an e2e register→login→logout flow.
> **Expected output:** the acceptance criteria all pass; DoD checklist green.
> **Out of scope:** OAuth/social login, password reset emails (later milestone), org invites.

## 13. Definition of Done (checklist)
- [ ] Acceptance criteria met
- [ ] Unit + integration + e2e tests green (Level 14), incl. negative cases
- [ ] Lint + type-check + contract-drift pass
- [ ] `audit_logs` events verified
- [ ] Docs updated (this milestone; `openapi.public.yaml`)
- [ ] No secrets committed; `SESSION_SECRET` from env

## 14. Rollback / migration notes
`0001_audit_logs` has a down migration (drop table). Feature is additive; reverting the code
removes the auth routes. No destructive changes to identity tables. Active sessions live only
in Redis and expire by TTL; flushing the auth session keyspace forces re-login safely.
