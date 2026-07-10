# Level 4 — Folder Structure

| | |
|---|---|
| **Product** | Rudra AI — *Autonomous Engineering Platform* |
| **Document** | Level 4 — Folder Structure |
| **Status** | Draft |
| **Version** | 0.1 |
| **Last updated** | 2026-07-01 |
| **Depends on** | [Level 2 — Architecture](level-2-architecture.md), [Level 3 — Tech Stack](level-3-tech-stack.md), [ADRs](../adr/) |
| **Consumed by** | Every milestone (each milestone's "Folder Changes" + "Files to Create" reference this tree) |

> **Purpose.** Fix *where everything lives* so that a milestone can say "add
> `apps/api-gateway/src/modules/projects/projects.service.ts`" and there is exactly one
> correct place for it. Every folder has a single stated purpose and a layering rule. This is
> the map coding agents follow; ambiguity here multiplies across 30–40 milestones.

---

## 1. Repository shape: monorepo

Rudra AI is a **pnpm-workspace monorepo** (TS) that also contains one **Python `uv` project**
(`ai-engine`). One repo, one CI, one Compose stack — consistent with self-hostability (P3)
and shared contracts (ADR-0001).

**Why monorepo:** shared types across the TS↔Py seam (generated from `api-contracts`), a
single source of truth for versions (Level 3 §0), atomic cross-service changes, and one
`docker compose up`. **Why not multi-repo:** version drift and cross-repo PRs are exactly the
friction ADR-0001's "generated contracts" strategy exists to avoid.

## 2. Top-level tree

```text
rudra-ai/
├── apps/                      # deployable services (one container each)
│   ├── web/                   # React + Vite SPA            (TS)
│   ├── api-gateway/           # Fastify — sole public entry (TS)
│   ├── mcp-runtime/           # Fastify + MCP SDK — tools   (TS)
│   └── ai-engine/             # FastAPI — Engineering Roles (PY)
│
├── packages/                  # shared TS libraries (not deployed alone)
│   ├── api-contracts/         # OpenAPI specs + generated TS types  (source of the seam)
│   ├── db/                    # Prisma schema + client (OWNS migrations)
│   ├── shared/                # framework-agnostic types, constants, utils
│   ├── ui/                    # shared React design-system components
│   ├── events/                # canonical event names + payload types (Level 13)
│   └── config/                # shared tsconfig / eslint / prettier presets
│
├── infra/                     # everything to run/ship the stack
│   ├── docker/                # one Dockerfile per service
│   ├── compose/               # docker-compose.yml (+ .override, .prod)
│   ├── db/                    # init SQL (pgvector, extensions), seed data
│   └── scripts/               # bootstrap, backup, generate-types, etc.
│
├── docs/                      # THE EDD (this documentation)
│   ├── 00-overview/           # Level 1, glossary, personas
│   ├── architecture/          # Levels 2,3,4,8,9,10,11,13,14,15
│   ├── adr/                   # Architecture Decision Records
│   ├── api/                   # Level 6 — OpenAPI contracts (human-readable)
│   ├── db/                    # Level 5 — schema + ER diagrams
│   ├── frontend/              # Levels 7, 12
│   ├── diagrams/              # shared Mermaid sequence/component diagrams
│   └── milestones/            # one file per milestone
│
├── .github/workflows/         # CI (lint, type-check, test, build per service)
├── pnpm-workspace.yaml        # workspace member globs
├── package.json               # root scripts (build/test/lint orchestration)
├── turbo.json (optional)      # task pipeline/cache (open question F1)
├── .env.example               # every env var, documented (12-factor)
├── .gitignore
└── README.md                  # project readme (points into docs/)
```

### Top-level purpose table

| Path | Purpose | Rule |
|---|---|---|
| `apps/*` | Independently deployable services; each maps 1:1 to a container. | An app may depend on `packages/*`, **never** on another app's source. Cross-app talk is HTTP only. |
| `packages/*` | Shared TS code consumed by apps at build time. | No package imports an app. `db` and `api-contracts` are the only packages that generate artifacts. |
| `infra/*` | Build, run, seed, back up. | No application logic here. |
| `docs/*` | The EDD. | Source of truth for *intent*; code must conform to it. |

## 3. `apps/web` — React SPA (Levels 7, 12)

```text
apps/web/
├── index.html
├── vite.config.ts
├── src/
│   ├── main.tsx               # app entry
│   ├── App.tsx                # providers + router mount
│   ├── routes/                # react-router route definitions
│   ├── pages/                 # one folder per top-level screen (Level 12)
│   │   ├── dashboard/
│   │   ├── projects/
│   │   ├── roles/             # Engineering Roles screens
│   │   ├── timeline/          # ⭐ Engineering Timeline (signature)
│   │   ├── knowledge-graph/
│   │   ├── evaluation/
│   │   ├── activity/          # observability/events
│   │   └── settings/
│   ├── features/              # feature logic grouped by domain
│   │   ├── timeline/          # timeline nodes, inspector panel
│   │   ├── chat/              # run/conversation UI + SSE
│   │   ├── roles/
│   │   ├── graph/
│   │   └── evaluation/
│   ├── components/            # generic, presentational, reusable
│   ├── hooks/                 # reusable React hooks
│   ├── api/                   # generated client + react-query hooks (from api-contracts)
│   ├── stores/                # zustand — UI-only client state
│   ├── lib/                   # helpers (formatters, sse client)
│   └── styles/                # global styles / theme tokens
└── package.json
```

**Layering rule:** `pages` compose `features`; `features` use `hooks` + `api` + `stores`;
`components` are dumb/presentational and never call `api` directly. The `web` app talks
**only** to `api-gateway` (never to `ai-engine`/`mcp-runtime`/DBs).

## 4. `apps/api-gateway` — Fastify, sole public entry

Modular-by-domain. Each domain module has the same five-file shape so placement is mechanical.

```text
apps/api-gateway/
├── src/
│   ├── server.ts              # bootstrap (listen)
│   ├── app.ts                 # build Fastify instance, register plugins + modules
│   ├── config/                # zod-validated env (fail-fast)
│   ├── plugins/               # cross-cutting Fastify plugins
│   │   ├── cors.ts  helmet.ts  rate-limit.ts (Redis)
│   │   ├── session.ts (Redis)  prisma.ts  redis.ts
│   │   └── error-handler.ts
│   ├── lib/                   # shared helpers
│   │   ├── sse.ts             # SSE fan-out (subscribes Redis pub/sub)
│   │   ├── events.ts          # emit domain events → Postgres + Redis
│   │   ├── ai-engine.client.ts   # typed HTTP client to ai-engine
│   │   └── mcp.client.ts         # typed HTTP client to mcp-runtime
│   └── modules/               # one folder per domain
│       ├── auth/              #   *.routes / *.controller / *.service / *.repository / *.schema
│       ├── users/
│       ├── organizations/
│       ├── projects/
│       ├── repositories/
│       ├── conversations/     # start/stream runs (proxies ai-engine)
│       ├── approvals/         # human-in-the-loop gate
│       └── events/            # read the timeline/audit feed
└── package.json
```

**The five-file module contract** (referenced by every backend milestone):

| File | Responsibility | May depend on |
|---|---|---|
| `X.routes.ts` | Declare routes + attach schema + auth guards | controller, schema |
| `X.controller.ts` | Parse/validate request → call service → shape response | service, schema |
| `X.service.ts` | Business logic, orchestration, events | repository, lib, other services |
| `X.repository.ts` | Data access only (Prisma/Redis) | prisma/redis clients |
| `X.schema.ts` | zod request/response schemas (also feed generated types) | — |

**Rule:** dependencies point downward only (routes → controller → service → repository).
Repositories never call services; controllers never touch the DB directly.

## 5. `apps/mcp-runtime` — tool execution (Level 9)

```text
apps/mcp-runtime/
├── src/
│   ├── server.ts  app.ts  config/
│   ├── registry/              # tool registration + discovery
│   ├── tools/                 # tool implementations, one folder each
│   │   ├── filesystem/        # fs.read / fs.write / fs.list ...
│   │   ├── github/            # github.readRepo / github.openPR ...
│   │   └── shell/             # sandboxed shell (guarded)
│   ├── permissions/           # per-tool permission checks
│   ├── execution/             # executor: timeouts, retries, sandboxing
│   ├── tracing/               # per-call spans → events
│   └── plugins/               # prisma, redis, error-handler
└── package.json
```

**Rule:** a tool is *pure execution* — it validates inputs, checks permission, runs, traces,
returns. No agent/planning logic here (that is `ai-engine`). New tools = new folder under
`tools/` + registry entry (this pattern is what Filesystem/GitHub tool milestones follow).

## 6. `apps/ai-engine` — Engineering Roles (Levels 8, 11, 14)

```text
apps/ai-engine/
├── pyproject.toml             # uv project
├── app/
│   ├── main.py                # FastAPI app (internal-only)
│   ├── core/                  # config (pydantic-settings), logging, deps
│   ├── api/                   # internal routers
│   │   ├── agents.py          # POST /internal/agents/run
│   │   ├── embeddings.py
│   │   └── evaluations.py
│   ├── roles/                 # ⭐ Engineering Roles (Level 11)
│   │   ├── base.py            # Role base class (prompt+tools+permissions+memory+kpis)
│   │   ├── planner.py
│   │   ├── architect.py
│   │   ├── backend_engineer.py
│   │   ├── frontend_engineer.py
│   │   ├── qa_engineer.py
│   │   ├── security_engineer.py
│   │   ├── documentation_engineer.py
│   │   └── devops_engineer.py
│   ├── orchestration/         # planner loop, role hand-off, run state machine
│   ├── prompts/               # versioned prompt templates (Level 8)
│   ├── models/                # ModelProvider abstraction (openai/anthropic/local)
│   ├── memory/                # semantic memory over pgvector (Level 8)
│   ├── graph/                 # Neo4j client + Cypher queries (Level 10)
│   ├── tools/                 # MCP client → calls mcp-runtime (never executes locally)
│   ├── evaluation/            # eval suites (Level 14)
│   ├── events/                # emit events → Postgres + Redis (Level 13)
│   └── db/                    # SQLAlchemy models/session (read/write Prisma-owned schema)
└── tests/
```

**Rule:** `roles/*` describe *who does what*; `orchestration/` decides *sequencing/hand-off*;
neither executes tools directly — they request them via `tools/` (the MCP client). Every
role subclasses `base.Role` so a new role is one file + registration.

## 7. `packages/` — shared libraries

| Package | Contains | Consumed by | Notes |
|---|---|---|---|
| `api-contracts` | OpenAPI YAML for public + internal APIs; **generated** TS types | web, api-gateway, mcp-runtime | The seam (ADR-0001). Python generates Pydantic from the same YAML via `infra/scripts`. |
| `db` | `schema.prisma`, generated Prisma client, migrations | api-gateway, mcp-runtime | **Sole owner** of the Postgres schema (Level 3 §0). |
| `shared` | pure TS types/constants/utils (no framework) | all TS apps/packages | No runtime deps on Fastify/React. |
| `ui` | shared React components / design tokens | web | The Level 7/12 design system. |
| `events` | canonical event name enums + payload types | api-gateway, mcp-runtime, web | Mirrors Level 13; Python has a generated twin. |
| `config` | shared `tsconfig`, `eslint`, `prettier` presets | all TS | Keeps lint/type rules uniform. |

## 8. `infra/` — run & ship

```text
infra/
├── docker/                    # api-gateway.Dockerfile, ai-engine.Dockerfile, ...
├── compose/                   # docker-compose.yml, .override.yml (dev), .prod.yml
├── db/                        # 001-extensions.sql (pgvector), seed/
└── scripts/                   # bootstrap.sh, backup.sh, generate-types.sh, seed.ts
```

`generate-types.sh` regenerates TS types + Pydantic models from `api-contracts` and **fails
CI on drift** (Level 3 §9). Nothing here contains business logic.

## 9. Naming & placement conventions (normative)

- **TS files:** `kebab-case` filenames; `PascalCase` React components; module files use the
  `domain.layer.ts` pattern (`projects.service.ts`).
- **Python files/modules:** `snake_case`; classes `PascalCase`.
- **One responsibility per file.** If a file needs a second responsibility, it needs a second
  file (and probably a new module folder).
- **Tests** live beside code (`*.test.ts`) or in `tests/` for Python, mirroring the module
  path. e2e tests live at repo root `e2e/` (Level 14).
- **No cross-app imports.** Enforced by ESLint boundaries + separate tsconfigs.
- **Config only from env**, validated at boot; no literals for secrets/URLs.
- **New feature → new module folder**, not additions to a "misc"/"utils" dumping ground.

## 10. Where a new milestone puts things (worked example)

> *Milestone: "GitHub Tool"* would touch, and only touch:
> - `apps/mcp-runtime/src/tools/github/` — the tool implementation
> - `apps/mcp-runtime/src/registry/` — register the tool
> - `packages/api-contracts/` — the internal tool contract (if shape changes)
> - `packages/db/schema.prisma` — if new tables (e.g. github credentials) are needed
> - `docs/milestones/NN-github-tool.md` — the milestone doc
>
> It would **not** touch `ai-engine/roles` (roles *request* the tool, they don't implement
> it) or `web` (unless a UI surface is in scope). This predictability is the point.

## 11. Open questions

| # | Question | Resolved in |
|---|---|---|
| F1 | Turborepo/Nx for task caching, or plain pnpm scripts? | Level 15 / CI milestone |
| F2 | Do `ui` tokens come from a named component library (T3)? | Level 7 |
| F3 | Monorepo path aliases (`@rudra/shared`) naming scheme? | first scaffolding milestone |

## 12. Changelog

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-07-01 | Initial draft: monorepo shape, full top-level tree, per-app trees (web, api-gateway, mcp-runtime, ai-engine), shared packages, infra, naming/placement conventions, worked milestone example. |
