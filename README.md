# Rudra AI — Autonomous Engineering Platform

> A **self-hostable** platform where AI **Engineering Roles** design, build, and preview software
> from a natural-language request, with every step visible on a live **Engineering Timeline**.

Its core is a **model-agnostic** AI gateway and an **MCP tool runtime** for safe filesystem/process
access, plus a **live preview** of what each run builds. See the vision in
[`docs/00-overview/product-vision.md`](docs/00-overview/product-vision.md).

---

## What it does

- **Engineering Roles** — a shared orchestrator plans a run, then executes role steps that write
  code via MCP tools.
- **Engineering Timeline** — every run is a live, inspectable timeline (steps, tool calls, streamed
  logs) backed by an append-only event store with SSE.
- **Live preview** — the runtime serves what a run builds so you can open it immediately.
- **Human approval gate** and **activity feed**.

## Architecture

Containers on one Compose network (single node; no Kubernetes for v1 — see
[ADR-0006](docs/adr/ADR-0006-docker-compose.md)):

| Service | Stack | Role |
|---|---|---|
| `web` (edge) | React 18 + Vite, served by **Caddy** | SPA + TLS + reverse proxy (public entrypoint) |
| `api-gateway` | Node 20 + **Fastify 5** (TS) | Public API, auth/sessions, orchestration, persistence |
| `mcp-runtime` | Node 20 + Fastify (TS) | MCP tool execution (`fs.*`, `proc.run`) + preview |
| `ai-engine` | Python 3.12 + **FastAPI** | Model gateway, agents/roles |
| `postgres` | Postgres 16 | System of record |
| `redis` | Redis 7 | Sessions, cache, rate-limit, pub/sub |

Persistence is via **Prisma** (Postgres). Internal service-to-service calls carry an
`X-Internal-Token`; browsers only ever reach `api-gateway` (through the edge). TS services run from
source under `tsx` in v1 images ([ADR-0007](docs/adr/ADR-0007-tsx-runtime.md)).

```
Browser ──▶ Caddy edge ──/api──▶ api-gateway ──▶ ai-engine ──▶ mcp-runtime
                 │                    │                │
              SPA (static)        Postgres/Redis     workspace files
```

## Tech stack

- **Monorepo:** pnpm workspaces (TS) + a `uv`-managed Python project. Node ≥ 20.18, pnpm 9.12.
- **Backend (TS):** Fastify 5, Zod, ioredis, argon2, Prisma 5.
- **AI engine (Py):** FastAPI, Pydantic v2, httpx.
- **Frontend:** React 18, React Router 6, TanStack Query 5, Zustand, Vite 5.
- **Data:** Postgres 16, Redis 7.
- **Ops:** Docker Compose, Caddy (automatic TLS).

## Quickstart — development

Prerequisites: Docker, Node ≥ 20.18 + `corepack`, and [`uv`](https://docs.astral.sh/uv/) for the
Python engine.

```bash
# 1. Install JS deps and start local dependencies (Postgres, Redis)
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

The full stack behind Caddy, with automatic migrations and periodic Postgres backups:

```bash
cp .env.prod.example .env.prod   # set strong secrets; SITE_ADDRESS + TLS_EMAIL for TLS
make prod-build
make prod-up                     # only the edge publishes :80/:443
make prod-logs
```

For automatic HTTPS, point `SITE_ADDRESS` at a domain that resolves to the host; otherwise it serves
plain HTTP on `:80`. Backups land in `./infra-backups`.

## Repository layout

```
apps/
  web/            React SPA
  api-gateway/    Public API + orchestration (Fastify)
  mcp-runtime/    MCP tool execution + preview (Fastify)
  ai-engine/      Agents + model gateway (FastAPI)
packages/
  db/             Prisma schema, migrations, generated client
  shared/         Errors, logger, crypto
  events/         Event catalog + types
  config/         Shared TS/ESLint config
  api-contracts/  OpenAPI spec (public API)
infra/
  compose/        compose.deps.yml (dev deps) + compose.prod.yml + Caddyfile
  docker/         Dockerfiles + backup script
  db/             Postgres init
docs/             Vision, architecture Levels, ADRs, milestone specs
```

## Documentation

- **Vision & principles:** [`docs/00-overview/product-vision.md`](docs/00-overview/product-vision.md)
- **Architecture Decision Records:** [`docs/adr/`](docs/adr/README.md)
- **API contract:** [`packages/api-contracts/openapi.public.yaml`](packages/api-contracts/openapi.public.yaml)

## License

Not yet specified. Add a `LICENSE` file before any public distribution.
