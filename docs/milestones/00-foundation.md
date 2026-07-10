# Milestone 0 — Foundation & Scaffolding

| | |
|---|---|
| **Milestone** | 0 — Foundation & Scaffolding |
| **Status** | Built (pending `pnpm install` + `make up/migrate` on a networked machine) |
| **Estimated effort** | 3–4 days |
| **Depends on** | — |
| **Levels referenced** | [3](../architecture/level-3-tech-stack.md), [4](../architecture/level-4-folder-structure.md), [5](../db/level-5-database-design.md), [14](../architecture/level-14-testing.md), [15](../architecture/level-15-deployment.md) |

> Stand up the monorepo, the shared packages, the local databases, and CI so that every later
> milestone has a consistent, reproducible place to add code. No product features yet — this
> is the runway.

---

## 1. Goal
Create the pnpm-workspace monorepo (+ Python `uv` project) exactly as Level 4 specifies, with
`packages/config`, `packages/shared`, `packages/db` (Prisma), and `packages/api-contracts`
scaffolded; a `compose.deps.yml` bringing up Postgres(+pgvector)/Redis/Neo4j for local dev;
the first Prisma migration (identity tables); and a CI pipeline that lints, type-checks, and
tests. `make dev` and `make test` work on a clean checkout.

## 2. Functional requirements
- FR-1 Monorepo with the Level 4 top-level tree; pnpm workspaces resolve `@rudra/*` packages.
- FR-2 `packages/db` holds `schema.prisma` and generates the Prisma client; first migration
  creates `organizations`, `users`, `memberships` (Level 5).
- FR-3 `packages/config` exports shared `tsconfig`/`eslint`/`prettier` presets; `packages/shared`
  exports the error `code` enum + base types.
- FR-4 `infra/compose/compose.deps.yml` runs Postgres/Redis/Neo4j with volumes + healthchecks;
  `infra/db/001-extensions.sql` enables `vector`.
- FR-5 Root `Makefile`: `dev`, `test`, `lint`, `typecheck`, `up`, `down`, `migrate`, `gen-types`.
- FR-6 CI (GitHub Actions) runs lint → typecheck → unit on push/PR.

## 3. Non-functional requirements
- **Performance:** `make up` (deps only) healthy in < 60s on a laptop.
- **Security:** `.env.example` documents every var; no secrets committed; `.gitignore` covers
  `.env`, build artifacts.
- **Reliability:** deterministic installs (pinned versions, Level 3 §0; committed lockfiles).
- **Observability:** structured-logger scaffold in `packages/shared` (used later, Level 13 §6).

## 4. Folder changes
Create the full Level 4 top-level tree: `apps/{web,api-gateway,mcp-runtime,ai-engine}`
(skeletons only), `packages/{api-contracts,db,shared,ui,events,config}`,
`infra/{docker,compose,db,scripts}`, `.github/workflows/`.

## 5. Files to create
- `pnpm-workspace.yaml`, root `package.json`, `Makefile`, `.env.example`, `.gitignore`, `README.md`.
- `packages/config/{tsconfig.base.json,eslint-preset.js,prettier.config.js}`.
- `packages/shared/src/{errors.ts,logger.ts,index.ts}` (error `code` enum, redaction-aware logger).
- `packages/db/{schema.prisma,package.json}` + generated client; `packages/db/migrations/…`.
- `packages/api-contracts/{openapi.public.yaml,openapi.internal.yaml}` (empty `paths: {}` stubs).
- `packages/events/src/index.ts` (event `type` enum stub, Level 13).
- App skeletons: `apps/api-gateway/src/{server.ts,app.ts,config/env.ts}`,
  `apps/mcp-runtime/src/{server.ts,app.ts}`, `apps/ai-engine/app/{main.py,core/config.py}`,
  `apps/web/{index.html,vite.config.ts,src/main.tsx,src/App.tsx}`.
- `infra/compose/compose.deps.yml`, `infra/db/001-extensions.sql`,
  `infra/scripts/generate-types.sh`.
- `.github/workflows/ci.yml`.

## 6. Database changes
First migration `0000_init_identity`: `organizations`, `users`, `memberships` with enums
`MembershipRole` and all indexes/uniques from Level 5 §8. Extension `vector` created by
`001-extensions.sql` before migrate.

## 7. Backend
Minimal: each TS app boots a Fastify instance with a `/health` route and env validation
(`config/env.ts`, fail-fast, Level 3 §1). `ai-engine` boots FastAPI with `/internal/health`.
No domain modules yet.

## 8. Frontend
`web` renders a placeholder "Rudra AI" page proving Vite + the dev proxy to `api-gateway`
work. No routing/features yet.

## 9. AI
None.

## 10. Acceptance criteria
- [ ] Fresh clone → `pnpm install` → `make up` brings Postgres/Redis/Neo4j healthy.
- [ ] `make migrate` applies `0000_init_identity`; tables exist with correct indexes.
- [ ] `make dev` starts all four apps; each `/health` (and ai-engine `/internal/health`) returns 200.
- [ ] `make lint`, `make typecheck`, `make test` all pass (even with near-zero tests).
- [ ] `make gen-types` runs and produces no diff (empty specs → empty output).
- [ ] CI is green on a PR.

## 11. Manual testing
1. `cp .env.example .env`; `pnpm install`; `make up`; wait for healthy.
2. `make migrate`; connect with a DB client → verify `users/organizations/memberships`.
3. `make dev`; `curl localhost:<gateway>/health` → `{status:"ok"}`; open the web placeholder.
4. Run `make lint typecheck test` → all pass.

## 12. Coding-agent prompt
> **Task:** Scaffold the Rudra AI monorepo per `docs/architecture/level-4-folder-structure.md`
> and `level-3-tech-stack.md`. **Do not build product features.**
> **Rules:** pnpm workspaces + `uv` for Python; pin versions to Level 3 §0; Prisma is the sole
> schema owner (Level 5 §1); every service validates env at boot and fails fast; no secrets in
> code. Follow the Prisma schema conventions (both-sided relations, cuid ids, timestamps,
> indexes). **Create:** the Level 4 top-level tree, the shared packages, `compose.deps.yml`
> with healthchecks + `001-extensions.sql`, the first migration (`organizations`, `users`,
> `memberships` from Level 5 §8), a root `Makefile` (dev/test/lint/typecheck/up/down/migrate/
> gen-types), and `ci.yml` (lint→typecheck→unit). **Expected output:** a clean checkout where
> `make up && make migrate && make dev` works and `/health` returns 200 on all services.
> **Out of scope:** auth, projects, any domain logic.

## 13. Definition of Done (checklist)
- [ ] Acceptance criteria met
- [ ] CI green (lint/type/unit)
- [ ] `.env.example` complete; no secrets committed
- [ ] README documents `make` targets + bring-up
- [ ] Level 4/5 referenced (not restated) in code comments where helpful

## 14. Rollback / migration notes
Greenfield — rollback = delete the branch. The `0000_init_identity` migration has a generated
down path; `make down -v` drops the dep volumes to reset local state.
