# Rudra AI — Autonomous Engineering Platform

> A **self-hostable** platform where specialized **AI Engineering Roles** — coordinated like a real
> engineering team — design, build, test, secure, document, and evolve software against a shared
> understanding of the codebase, with every step visible on an **Engineering Timeline**.

Its core is a **code knowledge graph** and **semantic memory** built in from the start (not bolted
on), a **model-agnostic** AI gateway, and an **MCP tool runtime** for safe filesystem/GitHub/process
access. See the full vision in [`docs/00-overview/product-vision.md`](docs/00-overview/product-vision.md).

**Status:** `v0.1.0` — all 30 build milestones implemented. See [CHANGELOG](CHANGELOG.md) and the
[v0.1.0 release notes](docs/releases/v0.1.0.md).

---

## What it does

- **Engineering Roles** — eight roles (Planner, Architect, Backend, Frontend, QA, Security, Docs,
  DevOps) driven by a shared orchestrator + versioned prompts. A run plans, then executes role steps
  that write code/tests/docs/CI via MCP tools.
- **Engineering Timeline** — every run is a live, inspectable timeline (steps, tool calls, streamed
  logs) backed by an append-only event store with SSE.
- **Code knowledge graph** — Neo4j graph of files/functions/calls; search, callers/callees, and
  blast-radius (impact) traversals with a browsable Graph UI.
- **Semantic memory** — pgvector embeddings for code/docs/messages.
- **Evaluation** — project eval suites (weighted rubrics) scored by an LLM-as-judge.
- **Human approval gate**, **activity feed**, **dashboard** (runs/cost/roles/tools/eval KPIs).

## Architecture

Seven containers on one Compose network (single node; no Kubernetes for v1 — see
[ADR-0006](docs/adr/ADR-0006-docker-compose.md)):

| Service | Stack | Role |
|---|---|---|
| `web` (edge) | React 18 + Vite, served by **Caddy** | SPA + TLS + reverse proxy (public entrypoint) |
| `api-gateway` | Node 20 + **Fastify 5** (TS) | Public API, auth/sessions, orchestration, persistence |
| `mcp-runtime` | Node 20 + Fastify (TS) | MCP tool execution (`fs.*`, `github.*`, `proc.run`) |
| `ai-engine` | Python 3.12 + **FastAPI** | Model gateway, agents/roles, embeddings, graph reads, judge |
| `postgres` | Postgres 16 + **pgvector** | System of record + semantic memory |
| `redis` | Redis 7 | Sessions, cache, rate-limit, pub/sub |
| `neo4j` | Neo4j 5 | Code knowledge graph |

Persistence is via **Prisma** (Postgres). Internal service-to-service calls carry an
`X-Internal-Token`; browsers only ever reach `api-gateway` (through the edge). TS services run from
source under `tsx` in v1 images ([ADR-0007](docs/adr/ADR-0007-tsx-runtime.md)).

```
Browser ──▶ Caddy edge ──/api──▶ api-gateway ──▶ ai-engine ──▶ mcp-runtime
                 │                    │                │
              SPA (static)        Postgres/Redis      Neo4j / workspace files
```

## Tech stack

- **Monorepo:** pnpm workspaces (TS) + a `uv`-managed Python project. Node ≥ 20.18, pnpm 9.12.
- **Backend (TS):** Fastify 5, Zod, ioredis, argon2, Prisma 5.
- **AI engine (Py):** FastAPI, Pydantic v2, httpx, neo4j driver.
- **Frontend:** React 18, React Router 6, TanStack Query 5, Zustand, Vite 5.
- **Data:** Postgres 16 (+pgvector), Redis 7, Neo4j 5.
- **Ops:** Docker Compose, Caddy (automatic TLS).

## Quickstart — development

Prerequisites: Docker, Node ≥ 20.18 + `corepack`, and [`uv`](https://docs.astral.sh/uv/) for the
Python engine.

```bash
# 1. Install JS deps and start local dependencies (Postgres, Redis, Neo4j)
make install
cp .env.example .env        # adjust if ports collide
make up

# 2. Apply database migrations
make migrate

# 3. Run the TypeScript apps (web, api-gateway, mcp-runtime)
make dev

# 4. In a second terminal, run the Python ai-engine
cd apps/ai-engine && uv sync --extra dev && cd -
make dev-ai
```

The web app is at http://localhost:5173 (Vite proxies `/api` → the gateway on `:4000`; the
`ai-engine` is on `:8000`, `mcp-runtime` on `:4100`). Model providers default to a deterministic
**mock**, so the whole stack runs offline out of the box.

Common tasks: `make lint`, `make typecheck`, `make test`, `make gen-types`.

## Quickstart — production-lite (Docker Compose)

The full stack behind Caddy, with automatic migrations and periodic Postgres backups
([Milestone 28](docs/milestones/28-deployment.md)):

```bash
cp .env.prod.example .env.prod   # set strong secrets; SITE_ADDRESS + TLS_EMAIL for TLS
make prod-build
make prod-up                     # only the edge publishes :80/:443
make prod-logs
```

For automatic HTTPS, point `SITE_ADDRESS` at a domain that resolves to the host; otherwise it serves
plain HTTP on `:80`. Backups land in `./infra-backups` (restore instructions in
[Milestone 28](docs/milestones/28-deployment.md#restore-a-backup)).

## Repository layout

```
apps/
  web/            React SPA
  api-gateway/    Public API + orchestration (Fastify)
  mcp-runtime/    MCP tool execution (Fastify)
  ai-engine/      Agents, model gateway, embeddings, graph, judge (FastAPI)
packages/
  db/             Prisma schema, migrations, generated client
  shared/         Errors, logger, crypto (SecretBox), GitHub client
  events/         Event catalog + types
  config/         Shared TS/ESLint config
  api-contracts/  OpenAPI spec (public API)
infra/
  compose/        compose.deps.yml (dev deps) + compose.prod.yml + Caddyfile
  docker/         Dockerfiles + backup script
  db/             Postgres init (extensions)
docs/             Vision, architecture Levels, ADRs, milestone specs
```

## Documentation

- **Vision & principles:** [`docs/00-overview/product-vision.md`](docs/00-overview/product-vision.md)
- **Architecture Decision Records:** [`docs/adr/`](docs/adr/README.md) (0001–0007)
- **Build plan (30 milestones, all built):** [`docs/milestones/`](docs/milestones/README.md)
- **API contract:** [`packages/api-contracts/openapi.public.yaml`](packages/api-contracts/openapi.public.yaml)

## Known limitations (v0.1.0)

See the [release notes](docs/releases/v0.1.0.md) for the full list. Highlights: model providers
default to a mock (real keys optional); the DevOps role can open PRs but auto branch-push from the
workspace is deferred; the Graph UI ships a dependency-free SVG explorer (Cytoscape deferred);
integration tests require Docker (testcontainers) and are skipped otherwise; single-node Compose only
(no horizontal scale / zero-downtime deploys yet).

## License

Not yet specified. Add a `LICENSE` file before any public distribution.
