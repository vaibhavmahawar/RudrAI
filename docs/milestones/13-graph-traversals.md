# Milestone 13 — Graph Traversals & API

| | |
|---|---|
| **Milestone** | 13 — Graph Traversals & API |
| **Status** | Implemented |
| **Estimated effort** | 3–4 days |
| **Depends on** | [Milestone 12](12-knowledge-graph-sync.md) |
| **Levels referenced** | [4](../architecture/level-4-folder-structure.md), [10](../architecture/level-10-knowledge-graph.md), [3](../architecture/level-3-infrastructure.md) |

> **The read path.** Expose the Level 10 §6 traversals as safe, parameterized REST endpoints under
> `/api/v1/projects/:id/graph` — never raw Cypher to clients (API3). ai-engine owns the Neo4j
> queries; the gateway authorizes, caches in Redis (keyed by a per-project graph version watermark),
> and returns client-ready JSON. `GraphUpdated` (M12) busts the cache.

---

## 1. Goal
- `GET /projects/:id/graph/search?q=` — fuzzy match on function name / file path.
- `GET /projects/:id/graph/functions/:sig/callers` and `/callees` — direct `CALLS` neighbours.
- `GET /projects/:id/graph/functions/:sig/impact?depth=` — transitive callers (blast radius) up to
  `depth` (variable-length `CALLS`).
- `GET /projects/:id/graph/overview` — node/edge counts + most-called functions.
- All reads are MEMBER-scoped and Redis-cached with a short TTL; a sync (which emits `GraphUpdated`)
  bumps the project's graph version so stale entries are never served.

## 2. Design decisions
- **D1 — ai-engine owns Neo4j; the gateway is a caching proxy.** The `neo4j` driver lives only in
  ai-engine (Level 4). The gateway calls token-guarded internal read endpoints and caches results.
- **D2 — Cache key = per-project version watermark, not content.** `graph:ver:{projectId}` is a Redis
  counter bumped on every successful sync (Level 10 §7). Read keys embed the current version, so a
  bump orphans all prior entries (which then expire via TTL). Cache is derived/rebuildable (Level 3
  §4) — on any Redis error the read falls through to ai-engine.
- **D3 — Blast radius is function-level for M13.** Level 10 §6 also lists `tables/:name/impact` and
  `apis/:route/dependencies`, but those need `Table`/`API` nodes + `READS/WRITES/EXPOSES` edges that
  the M12 parser does not yet populate. Those endpoints are **deferred** to a later milestone that
  extracts SQL/route bindings. M13 delivers the `CALLS`-based traversals, search, and overview — the
  value that the current graph data supports.
- **D4 — Internal read seam returns client-ready (camelCase) shapes** cached verbatim by the gateway,
  so there is no double-mapping. (The M12 sync seam uses snake_case for its request/response; reads
  optimise for the cache-proxy path.)
- **D5 — `depth` clamped to 1..5** and interpolated as a validated integer into the variable-length
  Cypher (parameters can't bind a `*1..n` bound); all other inputs are query parameters.

## 3. Functional requirements
- FR-1 ai-engine exposes token-guarded `GET /internal/graph/{search,overview}` and
  `/internal/graph/functions/{sig}/{callers,callees,impact}` (projectId as a query param).
- FR-2 Gateway exposes the public `/projects/:id/graph/*` routes; membership enforced in the service.
- FR-3 Results are cached under `graph:{projectId}:v{version}:{query}`; TTL default 60s.
- FR-4 A successful sync bumps `graph:ver:{projectId}`, invalidating cached traversals.
- FR-5 If ai-engine is unreachable, reads return `502 UPSTREAM_ERROR`.

## 4. Non-functional requirements
- **Safety:** no raw Cypher from clients; only fixed, parameterized traversals (API3).
- **Tenancy:** every query is `projectId`-scoped; cross-project reads are impossible.
- **Resilience:** Redis is best-effort — a cache miss/failure degrades to a live query, never an error.
- **Offline tests:** gateway service/cache unit-tested with fakes; Neo4j read queries covered by the
  auto-skipping integration test.

## 5. Files to create / change
**ai-engine:** `app/graph/neo4j_store.py` (read methods + `ensure_indexes` flag on `from_settings`);
`app/api/graph.py` (GET read endpoints); `tests/test_graph_route.py` (401s),
`tests/test_graph_neo4j_integration.py` (read assertions).
**api-gateway:** `src/lib/ai-engine.client.ts` (graph read methods); `src/lib/graph-cache.ts`;
`src/modules/graph/*` (repository/service/controller/routes); `src/app.ts` (wire graph routes +
shared cache; bump on sync); `src/modules/repositories/repositories.*` (bump cache after sync);
tests. **contracts:** `openapi.public.yaml` (+ graph read paths/schemas), `openapi.internal.yaml`.

## 6. Database changes
None. Reads hit Neo4j; the cache lives in Redis.

## 7. Backend
`Neo4jGraphStore` gains `search/callers/callees/impact/overview`. The gateway `GraphService` wraps
each in `GraphCache.wrap(projectId, suffix, fn)` after a MEMBER check; `RepositoriesService.syncGraph`
calls `GraphCache.bump(projectId)` after emitting `GraphUpdated`.

## 8. Frontend
None (the Cytoscape explorer is M26). These endpoints are its data source.

## 9. AI
Read seam only; the Context Builder that consumes these traversals lands with the roles milestones.

## 10. Acceptance criteria
- [ ] callers/callees return the correct direct neighbours for a known function.
- [ ] impact returns transitive callers with a `distance`, bounded by `depth`.
- [ ] search matches function names and file paths (case-insensitive).
- [ ] overview returns counts + top-called functions.
- [ ] second identical read is served from cache; a sync bump forces a re-query.
- [ ] all read endpoints require `X-Internal-Token` (ai-engine) / a session (gateway).

## 11. Manual testing
```bash
curl -s "localhost:4000/api/v1/projects/<pid>/graph/overview" -H "cookie: ..." | jq
curl -s "localhost:4000/api/v1/projects/<pid>/graph/search?q=handler" -H "cookie: ..." | jq
curl -s "localhost:4000/api/v1/projects/<pid>/graph/functions/<sig>/impact?depth=3" -H "cookie: ..." | jq
```

## 12. Definition of Done
- [ ] Acceptance criteria met; ruff + pytest green (offline suite); vitest + typecheck + lint green.
- [ ] Neo4j integration test passes with a DB up; skips cleanly otherwise.

## 13. Rollback
Remove the gateway `graph` module + `graph-cache.ts`, the ai-engine read endpoints/methods, and the
sync-time cache bump. No schema or migration changes.
