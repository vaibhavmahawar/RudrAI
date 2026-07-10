# Milestone 28 — Deployment (Compose prod-lite)

| | |
|---|---|
| **Milestone** | 28 — Deployment (Compose prod-lite) |
| **Status** | Implemented |
| **Estimated effort** | 3–4 days |
| **Depends on** | most prior milestones (packages the whole stack) |
| **Levels / ADRs** | [ADR-0006](../adr/ADR-0006-docker-compose.md), Level 15 (deployment) |

> A single-node **production-lite** deployment: every service packaged as a Docker image and wired
> by one `compose.prod.yml`, fronted by a **Caddy** reverse proxy (automatic TLS), with a one-shot
> **Prisma migrate** init job and a **pg_dump backup** sidecar. `docker compose up` on a fresh host
> brings up the whole platform (ADR-0006 / Level 1 §9 "self-host success").

---

## 1. Goal
- Turn the dev-only stack (deps in Compose, apps via `pnpm dev`/`uv`) into a self-contained,
  reproducible deployment behind one HTTPS entrypoint, with schema migrations applied automatically
  and periodic database backups.

## 2. Design decisions
- **D1 — Caddy edge, single public port.** Only the `edge` (Caddy) container publishes 80/443. It
  serves the built SPA and reverse-proxies `/api/*` to `api-gateway` (the sole public backend);
  `ai-engine` and `mcp-runtime` stay on the internal network. Caddy gives automatic Let's Encrypt
  TLS with a two-line config; set `SITE_ADDRESS=your.domain` + `TLS_EMAIL` for real certs, or leave
  the default `:80` for local/LAN.
- **D2 — Run TypeScript services under `tsx`, not `node dist/…`.** The workspace packages
  (`@rudra/db`, `@rudra/shared`, `@rudra/events`) intentionally export **TS source**
  (`exports → ./src/index.ts`), so a plain `node dist/server.js` can't resolve them without
  refactoring every package's build+exports. For a v1 single-node target, running `tsx src/server.ts`
  is simpler and robust; compiling+repackaging the workspace graph is a future optimization.
- **D3 — One shared Node image.** `api-gateway`, `mcp-runtime`, and the `migrate` job run from the
  **same** image (`infra/docker/node.Dockerfile`); only the `command` differs. Cuts build time and
  drift. Prisma client is generated at build time (no DB needed).
- **D4 — Debian slim base (not alpine) for Node.** Avoids musl/Prisma engine + native-module
  (`argon2`) friction; `openssl` is installed for Prisma.
- **D5 — Migrations as an init job.** A `migrate` service runs `prisma migrate deploy` and exits;
  `api-gateway`/`mcp-runtime` `depends_on: { migrate: service_completed_successfully }`, so the app
  never serves against an un-migrated schema.
- **D6 — Backups as a sidecar.** A tiny `postgres:16-alpine` container loops `pg_dump | gzip` into a
  `backups` volume on an interval with retention pruning. Simple, restore is a documented one-liner.
- **D7 — Shared workspace volume.** `mcp-runtime` (writes code via `fs.*`) and `ai-engine` (reads it
  for graph sync) mount the same `workspaces` volume at `/workspaces` (`WORKSPACE_ROOT`).
- **D8 — Secrets/config via `.env.prod`.** Compose interpolates infra values (`--env-file .env.prod`)
  and injects app secrets into containers (`env_file`); derived service-to-service URLs are set in
  compose `environment:` so they can't be misconfigured.

## 3. Functional requirements
- FR-1 `make prod-build && make prod-up` builds all images and starts the full stack.
- FR-2 Schema migrations applied before the apps accept traffic.
- FR-3 SPA served over the edge; API + SSE reachable at `/api/*` same-origin.
- FR-4 Automatic TLS when a domain is configured; plain HTTP for local.
- FR-5 Periodic Postgres backups with retention; documented restore.
- FR-6 Healthchecks + `restart: unless-stopped` on long-running services.

## 4. Non-functional requirements
- Internal services not published to the host. Named volumes persist Postgres/Redis/Neo4j/workspaces/
  backups/Caddy state. No secrets committed (`.env.prod` git-ignored; `.env.prod.example` shipped).

## 5. Files to create / change
`infra/docker/node.Dockerfile`, `infra/docker/ai-engine.Dockerfile`, `infra/docker/web.Dockerfile`,
`infra/docker/backup.sh`, `infra/compose/compose.prod.yml`, `infra/compose/Caddyfile`,
`.dockerignore`, `.env.prod.example`, `Makefile` (prod targets), `docs/milestones/README.md`.

## 6. Database changes
None (existing migrations are applied by the init job).

## 7. Backend
No app code changes. Packaging + orchestration only.

## 8. Frontend
No code changes. The SPA is built with the same-origin default (`VITE_API_BASE_URL` unset → `/api/v1`)
and served by the edge.

## 9. AI
`ai-engine` packaged with `uv sync --frozen --no-dev`; runs `uvicorn app.main:app`.

## 10. Acceptance criteria
- [x] One shared Node image runs gateway/mcp-runtime/migrate via distinct commands.
- [x] Edge serves SPA + proxies `/api` (SSE-safe `flush_interval -1`) with optional auto-TLS.
- [x] `migrate` job gates the apps via `service_completed_successfully`.
- [x] Backup sidecar dumps on an interval with retention.
- [x] Only the edge publishes ports; internal services stay private.

## 11. Manual testing
On a Docker host: copy `.env.prod.example` → `.env.prod`, set strong secrets (and `SITE_ADDRESS`/
`TLS_EMAIL` for TLS), then `make prod-build && make prod-up`. Visit the site, register/login, start a
run. `docker compose ... logs -f`. **Note:** images are built/run on a Docker host — the dev sandbox
here has no Docker, so the compose file and Dockerfiles are validated structurally (YAML parse +
path/command review), not by an in-sandbox build.

## 12. Definition of Done
- [x] Compose file parses; service graph, volumes, healthchecks, and depends-on conditions reviewed.
- [x] Makefile `prod-*` targets added; roadmap updated.

## 13. Rollback
Deployment is additive (new infra files); remove `compose.prod.yml` + Dockerfiles + `prod-*` targets.
Dev flow (`make up` + `pnpm dev`) is unchanged.

## Restore a backup
```sh
gunzip -c infra-backups/<db>-<ts>.sql.gz | \
  docker compose --env-file .env.prod -f infra/compose/compose.prod.yml \
  exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"
```
