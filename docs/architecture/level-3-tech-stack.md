# Level 3 — Complete Tech Stack

| | |
|---|---|
| **Document** | Level 3 — Tech Stack |
| **Status** | Draft |
| **Version** | 0.1 |
| **Last updated** | 2026-07-01 |
| **Depends on** | [Level 2 — Architecture](level-2-architecture.md), [ADRs 0001–0006](../adr/) |
| **Consumed by** | Levels 4 (folders), 5 (DB), 6 (API), 15 (deployment); every milestone |

> **Purpose.** Level 2 + the ADRs decided *what* technologies and *why*. Level 3 is the
> operational contract for *how each one is used*: pinned versions, client libraries,
> configuration, connection pooling, persistence/backup, and — for each — the explicit
> **"what goes in / what never goes in"** and its scaling limit. This is the reference a
> coding agent consults while implementing any milestone.
>
> To avoid duplication, the "why not X" reasoning is **not repeated here** — it lives in the
> linked ADR. Level 3 assumes the decision and specifies its use.

---

## 0. Version matrix (single source of truth for pins)

> Versions are pinned for reproducibility (P3 self-host). Bumps happen via a dependency-update
> milestone, never ad hoc. `~` = patch-flexible, exact = locked.

| Component | Version (target) | Image / package | Notes |
|---|---|---|---|
| Node.js | 22 LTS | `node:22-slim` | LTS line for stability |
| pnpm | 9.x | corepack | monorepo package manager |
| TypeScript | 5.x | `typescript` | strict mode on |
| Fastify | 5.x | `fastify` | api-gateway + mcp-runtime |
| Python | 3.12 | `python:3.12-slim` | matches AI-lib support |
| uv | latest | `uv` | Python dependency/venv manager |
| FastAPI | 0.11x | `fastapi` | ai-engine |
| Uvicorn | latest | `uvicorn[standard]` | ASGI server |
| PostgreSQL | 16 | `pgvector/pgvector:pg16` | includes pgvector |
| pgvector | 0.7+ | (in image) | HNSW support |
| Redis | 7.x | `redis:7-alpine` | AOF persistence for queue durability |
| Neo4j | 5.x Community | `neo4j:5-community` | Cypher, APOC core |
| React | 18/19 | `react` | web SPA |
| Vite | 5.x | `vite` | web build/dev |
| Prisma | 5.x | `prisma` | Node ORM/migrations (Postgres) |
| SQLAlchemy + Alembic | 2.x / latest | `sqlalchemy`, `alembic` | Python ORM/migrations (Postgres) |
| Docker Engine | 24+ | — | Compose v2 |

> **Migration ownership rule (important):** Postgres has **two** clients (Prisma in TS,
> SQLAlchemy in Python). To avoid dueling migration histories, **Prisma owns the schema and
> migrations**; the Python side is generated/introspected read-and-write models against that
> schema. This is recorded as a follow-on obligation in Level 5. (Alternative — split schema
> ownership by module — is noted as open question T1 below.)

---

## 1. Node.js + TypeScript (Fastify)

**Role:** `api-gateway` (sole public entrypoint) and `mcp-runtime` (tool execution).
**Decision:** [ADR-0001](../adr/ADR-0001-polyglot-backend.md). **Framework lean:** Fastify
(open question A1 / T2 below).

**Why Node here (operational):** first-class **MCP TypeScript SDK**, shared types with the
React frontend, excellent async I/O for a gateway that mostly orchestrates network calls and
streams SSE.

**Libraries (target):**
- HTTP: `fastify` + `@fastify/cors`, `@fastify/helmet`, `@fastify/rate-limit` (Redis store).
- Validation: `zod` (also the source for generated request/response types).
- DB: `prisma` (client + migrations).
- Redis: `ioredis`.
- Queue: `bullmq`.
- Auth: `@fastify/session` (Redis-backed) + `argon2` for password hashing.
- MCP: `@modelcontextprotocol/sdk`.
- Testing: `vitest` + `supertest`-style Fastify `inject`.

**Configuration:** 12-factor via env; a typed `config` module validates env with zod at boot
and **fails fast** on missing/invalid values.

**Connection pooling:** Prisma manages the Postgres pool (`connection_limit` tuned per
service); `ioredis` single shared client per process.

**Concurrency model:** single-threaded event loop per container; scale by running more
containers behind the gateway later (Level 15). CPU-bound work must not live here — it goes
to `ai-engine` or a worker.

**Limit / when it stops being enough:** heavy CPU work or >1 node coordination → move to
workers / a broker (see ADR-0003 exit condition).

---

## 2. Python + FastAPI

**Role:** `ai-engine` — agent orchestration, model gateway, embeddings, evaluation.
**Decision:** [ADR-0001](../adr/ADR-0001-polyglot-backend.md).

**Why Python here (operational):** the mature ecosystem for agents, provider SDKs, embeddings,
and evaluation lives in Python; `ai-engine` is where the novel work concentrates (P7).

**Libraries (target):**
- API: `fastapi` + `uvicorn[standard]`.
- Validation/models: `pydantic` v2 (generated from the shared OpenAPI contract).
- Model providers: official SDKs (`openai`, `anthropic`) behind one internal `ModelProvider`
  interface; local models via an OpenAI-compatible endpoint (e.g. Ollama/vLLM) — provider is
  a **config switch** (Levels 2 §6, 8).
- DB: `sqlalchemy` 2.x (async) against the Prisma-owned schema; `alembic` not used for schema
  authorship (see migration ownership rule) — only for read models if ever needed.
- Vectors: `pgvector` Python bindings via SQLAlchemy.
- Redis: `redis` (async client).
- Graph: `neo4j` official driver.
- Testing: `pytest` + `pytest-asyncio` + `httpx` test client.

**Configuration:** `pydantic-settings`, env-driven, fail-fast at boot (mirrors the TS side).

**Concurrency model:** async ASGI; blocking model/embedding calls run in threadpools or via
async SDKs. Long agent runs stream results back to `api-gateway`.

**Network posture:** **never internet-facing.** Bound to the internal Compose network;
reachable only from `api-gateway` (and it calls out only to `mcp-runtime` + LLM providers).

**Limit:** GIL/CPU limits for embedding-heavy batches → batch on workers; heavy vector scale
→ ADR-0005 exit.

---

## 3. PostgreSQL 16

**Role:** primary system-of-record for all durable relational data + host for pgvector.
**Decision:** [ADR-0002](../adr/ADR-0002-postgresql.md).

**What goes in Postgres:**
- Identity & tenancy: `users`, `organizations`, memberships.
- Product: `projects`, `repositories`, `agents` (config), `conversations`, `messages`.
- Runtime records: `tool_calls`, `runs`, `evaluations`, `approvals`.
- **Append-only `events` / `audit_logs`** (P2) — the durable, queryable trace.
- Embeddings (via pgvector, §6).

**What must NEVER go in Postgres:** ephemeral session blobs, rate-limit counters, live
streaming tokens, transient cache — those are Redis (§4). Relationship-traversal indexes of
the codebase — that's Neo4j (§5).

**Client & migrations:** **Prisma owns the schema + migrations** (see §0 rule). Follow the
repo's Prisma [schema conventions](../../) — both sides of every relation with `@relation`,
`@id @default(cuid())` or autoincrement, `createdAt`/`updatedAt` timestamps, `@@index` on
hot-query columns, `@unique`/`@@unique` on natural keys.

**Connection pooling:** per-service Prisma pool; a pooler (PgBouncer) is a documented Level 15
addition, not a v1 requirement.

**Persistence & backup:** named Docker volume; `pg_dump` scheduled backup documented in
Level 15. WAL/PITR is a future-stage concern.

**Indexing policy (set now, applied in Level 5):** index every foreign key used in a filter,
add partial indexes for status columns, GIN on JSONB payloads that are queried, and dedicated
ANN indexes for vector columns (§6).

**Limit:** ADR-0002 exit conditions (event volume, vector scale, OLAP contention).

---

## 4. Redis 7

**Role:** ephemeral, high-churn, latency-sensitive data + fan-out + queue.
**Decision:** [ADR-0003](../adr/ADR-0003-redis.md).

**Exactly what goes in Redis (the five jobs):**
| Purpose | Structure | Key pattern | TTL |
|---|---|---|---|
| Sessions | hash | `sess:{sessionId}` | rolling, e.g. 7d |
| Rate limiting | counter | `rl:{scope}:{id}` | window (e.g. 60s) |
| Cache | string/hash | `cache:{namespace}:{key}` | short (secs–mins) |
| Streaming pub/sub | channel | `stream:run:{runId}` | n/a (live) |
| Job queue | BullMQ keys | `bull:{queue}:*` | managed by BullMQ |

**What must NEVER go in Redis:** any source of truth (users/projects/events/tool-calls),
authoritative agent memory (only short-TTL caches of it), anything needing multi-entity
transactions. This "never" list is normative and referenced across later Levels.

**Client:** `ioredis` (Node), `redis` async (Python). One shared client per process.

**Persistence:** AOF enabled (`appendonly yes`) so the **job queue** survives restarts;
sessions/cache are acceptable to lose (they rebuild or re-auth). Named Docker volume.

**Delivery semantics:** pub/sub is best-effort/live; guaranteed history comes from the
Postgres event store. UI uses Redis for *live* tokens, Postgres for *replay*.

**Limit:** ADR-0003 exit conditions (queue guarantees, multi-node streaming, memory growth).

---

## 5. Neo4j 5 (Community)

**Role:** the code knowledge graph. **Decision:** [ADR-0004](../adr/ADR-0004-neo4j.md).
Full modeling in [Level 10](level-10-knowledge-graph.md).

**Node labels (v1):** `Repository`, `File`, `Function`, `API`, `Table`, `Developer`.
**Relationships:** `CONTAINS`, `DEFINES`, `CALLS`, `EXPOSES`, `READS`/`WRITES`, `AUTHORED`.
**Cross-store link:** every node carries the Postgres id of its counterpart (e.g.
`repository_id`) — Postgres is truth, Neo4j is the structural index (P1).

**What goes in Neo4j:** only structural/relationship data used for traversal & blast-radius
queries. **Never:** authoritative entity data, embeddings, or event logs.

**Client:** official `neo4j` drivers (Node + Python). **Query language:** Cypher. APOC core
for utility procedures only.

**Sync:** rebuilt/updated from repo state via a background job (queued in Redis/BullMQ). The
trigger strategy (on-commit vs on-demand vs incremental) is open question **A4**, decided in
Level 10.

**Persistence:** named Docker volume; export/backup documented in Level 15.

**Limit:** ADR-0004 exit conditions (in-memory shallow graph → CTEs; scale → Memgraph/cluster).

---

## 6. pgvector (extension in PostgreSQL)

**Role:** semantic memory embeddings. **Decision:** [ADR-0005](../adr/ADR-0005-pgvector.md).
Embedding pipeline detail in [Level 8](level-8-ai.md).

**What gets embedded:** code (functions/files), API specs & docs, conversation history.
**Never embedded:** transient/streaming tokens, secrets.

**Storage model:** an `embeddings` table (or per-type tables) with a `vector` column, a
`source_type`/`source_id` FK to the source row, the embedding model name, and `createdAt`. A
row's embedding is always traceable to its source (P1).

**Index:** **HNSW** for read-heavy similarity (better recall/latency than IVFFlat for our
scale); distance operator chosen to match the embedding model (cosine by default). Index
params (`m`, `ef_construction`, `ef_search`) tuned in Level 8.

**Refresh cadence (open question Q3, decided in Level 8):** code on repo sync; docs on change;
messages on finalize. Updates are enqueued as jobs; stale vectors are re-embedded, not left.

**Limit:** ADR-0005 exit conditions (millions of vectors / strict SLOs → dedicated vector DB;
isolate to a Postgres replica first).

---

## 7. React + Vite (web)

**Role:** the single-page app; talks only to `api-gateway` (Levels 7, 12).

**Libraries (target):**
- Build/dev: `vite`; language: TypeScript (strict).
- Data fetching/cache: `@tanstack/react-query` (server state) — the "stores" in Level 7.
- Client state: lightweight (`zustand`) for UI-only state.
- Routing: `react-router`.
- Streaming: native `EventSource` (SSE) for live agent tokens (SSE vs WS is open question A3).
- Styling/UI: a component library selected in Level 7/12 (kept out of scope here).
- Testing: `vitest` + React Testing Library; e2e in Level 14.

**Type-sharing:** request/response types generated from the OpenAPI contract (Level 6) — the
frontend never hand-writes API types.

**Limit:** none at v1 scale; SSR/edge concerns are out of scope (SPA is sufficient).

---

## 8. Model provider layer (cross-cutting, inside ai-engine)

Not a datastore, but a stack decision: providers (OpenAI, Anthropic, local via
OpenAI-compatible endpoint) sit behind **one internal `ModelProvider` interface**. Switching
providers or models is a **config change**, never a code change. Retries, timeouts, and
token/cost accounting live at this layer and emit events (Level 13). Detailed in Level 8.

**Supported at launch (open question Q4, finalized in Level 8):** at least one hosted
(Anthropic or OpenAI) + one local path (Ollama/vLLM) to honor self-hostability (P3).

---

## 9. Cross-cutting tooling

| Concern | Choice | Notes |
|---|---|---|
| Monorepo | pnpm workspaces (+ a Python `uv` project) | Level 4 defines the layout |
| Lint/format (TS) | ESLint + Prettier | enforced in CI |
| Lint/format (Py) | Ruff (+ Ruff format) | replaces flake8/black/isort |
| Type-check | `tsc --noEmit`, `mypy`/`pyright` | CI gate |
| Contract types | OpenAPI → `openapi-typescript` (TS) + `datamodel-code-generator` (Pydantic) | fails CI on drift |
| Tests | Vitest (TS), Pytest (Py), Playwright (e2e) | Level 14 |
| Commit hygiene | Conventional Commits | feeds release notes / versioning |
| CI | GitHub Actions | lint + type + test + build per service |

---

## 10. Stack-at-a-glance

```mermaid
flowchart LR
    subgraph TS["TypeScript / Node 22"]
        W["web\nReact+Vite"]
        G["api-gateway\nFastify"]
        MC["mcp-runtime\nFastify + MCP SDK"]
    end
    subgraph PY["Python 3.12"]
        AE["ai-engine\nFastAPI"]
    end
    subgraph DATA["Data"]
        PG[("PostgreSQL 16\n+ pgvector")]
        RD[("Redis 7")]
        NE[("Neo4j 5")]
    end
    W --> G --> AE
    G --> MC
    AE --> MC
    G --- PG & RD
    AE --- PG & RD & NE
    MC --- PG & RD
```

## 11. Open questions (for later Levels)

| # | Question | Resolved in |
|---|---|---|
| T1 | Postgres schema ownership: single owner (Prisma) vs split-by-module? | Level 5 |
| T2 | Fastify vs NestJS for the Node services (A1)? | Level 4/5 ADR |
| T3 | Exact component/UI library for `web`? | Level 7 |
| T4 | Local-model runtime: Ollama vs vLLM as the default self-host path? | Level 8 |

## 12. Changelog

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-07-01 | Initial draft: version matrix + per-tech operational deep dives (Node/TS, Python/FastAPI, Postgres, Redis, Neo4j, pgvector, React/Vite, model layer, cross-cutting tooling). |
