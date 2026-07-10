# Level 15 — Deployment

| | |
|---|---|
| **Product** | Rudra AI — *Autonomous Engineering Platform* |
| **Document** | Level 15 — Deployment |
| **Status** | Draft |
| **Version** | 0.1 |
| **Last updated** | 2026-07-01 |
| **Depends on** | [Level 2](level-2-architecture.md), [Level 3](level-3-tech-stack.md), [ADR-0006](../adr/ADR-0006-docker-compose.md), [Level 13](level-13-observability.md) |
| **Consumed by** | Deployment milestone; ops runbook |

> **Purpose.** Define how Rudra AI is packaged and run across stages — **Local → Docker →
> Docker Compose → Production** — with **no Kubernetes initially** (ADR-0006). Resolves **F1**
> (task runner), **DB2** (event partitioning), **OB1/OB2** (retention, otel).

---

## 1. Stages

```mermaid
flowchart LR
    L["Local\n(native dev servers)"] --> D["Docker\n(per-service images)"]
    D --> C["Docker Compose\n(full stack, one command)"]
    C --> P["Production-lite\n(single node/VM + Compose)"]
```

| Stage | What | When |
|---|---|---|
| **Local** | `pnpm dev` (web/api/mcp) + `uv run` (ai-engine); DBs via a lightweight `compose.deps.yml` (Postgres/Redis/Neo4j only) | daily dev |
| **Docker** | each service built as an image (multi-stage) | CI, reproducibility |
| **Compose** | full 7-container stack via `docker compose up` | demo, e2e, self-host |
| **Production-lite** | Compose on a VM behind a reverse proxy + TLS | the deployable target |

## 2. Images (Level 3 §0 pins)

- Multi-stage Dockerfiles in `infra/docker/`; slim runtime bases (`node:22-slim`,
  `python:3.12-slim`). Non-root user; only production deps in the final layer.
- `web` builds to static assets served by the `api-gateway` (or a small static server) —
  keeps the public surface single-origin (simplifies CORS/CSRF, Level 6).
- Images are tagged by git SHA + semver; built in CI (Level 14 §7).

## 3. Compose topology

```text
services:
  web          # static build (or nginx) — optional if served by gateway
  api-gateway  # public :443 via reverse proxy; depends_on: postgres, redis (healthy)
  mcp-runtime  # internal; depends_on: postgres, redis
  ai-engine    # internal; depends_on: postgres, redis, neo4j
  postgres     # pgvector/pgvector:pg16; volume: pgdata; init: 001-extensions.sql
  redis        # appendonly yes; volume: redisdata
  neo4j        # 5-community; volume: neo4jdata
networks: [ internal ]     # only reverse-proxy/gateway exposed publicly
volumes: [ pgdata, redisdata, neo4jdata ]
```
- Files: `infra/compose/docker-compose.yml` (base), `.override.yml` (dev conveniences),
  `.prod.yml` (resource limits, restart policies, no dev mounts).
- **Healthchecks + `depends_on: condition: service_healthy`** enforce start order (Level 13 §7).
- **Only** the reverse proxy / `api-gateway` is published; `ai-engine`/`mcp-runtime`/DBs stay
  on the internal network (Level 2 network posture).

## 4. Configuration & secrets

- 12-factor: all config via env from `.env` (documented in `.env.example`). Fail-fast
  validation at boot (Levels 3 §1). No secrets in images or git.
- Secrets: `.env` on the host (chmod-restricted) for v1; a secrets manager is a future add.
- Distinct env sets per stage; `DATABASE_URL`, `REDIS_URL`, `NEO4J_URI`, provider keys,
  `INTERNAL_TOKEN`, `SESSION_SECRET`.

## 5. Database lifecycle

- **Migrations:** `prisma migrate deploy` runs as a one-shot init step before app containers
  accept traffic (Prisma is sole schema owner, Level 5 §1). pgvector extension created via
  `infra/db/001-extensions.sql` before first migrate.
- **Backups:** scheduled `pg_dump` (+ Neo4j `neo4j-admin dump`) to a mounted backup volume;
  restore procedure documented in the runbook. Redis AOF covers queue durability (Level 3 §4).
- **Event retention (DB2/OB1):** for v1, keep all `events`; add a scheduled archival/downsample
  job when volume warrants (partition `events` by month at that point — ADR-0002 exit).

## 6. Production-lite hardening

- **Reverse proxy** (Caddy/Traefik) terminates TLS, sets security headers, forwards to
  `api-gateway`. Automatic HTTPS via Caddy for a simple self-host story.
- **Restart policies** (`unless-stopped`), **resource limits** per service, log rotation.
- **Rate limiting** at the gateway (Redis-backed, Level 6). CORS locked to the app origin.
- **Observability (OB2):** structured logs shipped to a file/stdout; OpenTelemetry export +
  Prometheus/Grafana are **opt-in** here, not required for single-node (Level 13 §5).

## 7. Task runner (F1)

**Decision: plain pnpm scripts + a root `Makefile` for cross-language tasks** at v1
(Turborepo/Nx deferred). Rationale: the task graph is small; a Makefile (`make dev`,
`make test`, `make up`, `make migrate`) is transparent and language-agnostic. Introduce
Turborepo only if build/test times or caching become a bottleneck.

## 8. The scaling path (when Compose stops being enough — ADR-0006)

| Trigger | Move |
|---|---|
| Need HA / zero-downtime / self-healing | k3s → Kubernetes, reusing the same images |
| DB HA/failover | managed Postgres or an operator; PgBouncer for pooling |
| Vector scale | dedicated vector DB (ADR-0005 exit) |
| Event volume | partition/archive `events`; dedicated broker for the queue (ADR-0003 exit) |
| Multi-node streaming | Redis Streams / event bus (ADR-0003 exit) |

None are v1 requirements; all are documented so the growth path is deliberate, not a rewrite.

## 9. One-command bring-up (acceptance)

```bash
cp .env.example .env      # fill secrets
make up                   # docker compose up --build; runs migrations; healthchecks gate
# → open https://localhost  (reverse proxy) → register → create project → start a run
```
"Self-host success" (Level 1 §9) = this works on a fresh machine. It's an e2e-tested path
(Level 14 §4).

## 10. Open questions

| # | Question | Resolved in |
|---|---|---|
| DP1 | Reverse proxy choice: Caddy (auto-TLS, simplest) vs Traefik? | deployment milestone |
| DP2 | Backup destination (local volume vs object storage) for self-host? | deployment milestone |

## 11. Changelog

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-07-01 | Initial draft: four deployment stages, image strategy, Compose topology + healthchecks + network posture, config/secrets, DB migration/backup/retention, production-lite hardening (reverse proxy/TLS), task-runner decision (F1), scaling path (ADR exits), one-command bring-up acceptance. Resolves F1, DB2, OB1/OB2. |
