# Milestone 12 — Knowledge Graph Sync

| | |
|---|---|
| **Milestone** | 12 — Knowledge Graph Sync |
| **Status** | Implemented |
| **Estimated effort** | 4–5 days |
| **Depends on** | [Milestone 4](04-repositories-integrations.md), [Milestone 8](08-memory-pgvector.md) |
| **Levels referenced** | [4](../architecture/level-4-folder-structure.md), [8](../architecture/level-8-ai.md), [10](../architecture/level-10-knowledge-graph.md), [13](../architecture/level-13-observability.md) |

> **The differentiator's write path.** Parse a project's working tree into the Level 10 code graph
> in Neo4j — `Repository/File/Function` nodes and `CONTAINS/DEFINES/CALLS` edges — with **incremental,
> hash-diffed, idempotent `MERGE`** sync (only changed files re-parsed; deleted files pruned). The
> read path (callers/callees/blast-radius + Redis cache) is **M13**. ai-engine owns the parse +
> Neo4j write; api-gateway owns the public trigger and emits `GraphUpdated`.

---

## 1. Goal
- `POST /api/v1/repositories/:id/sync` (gateway) → ai-engine `POST /internal/graph/sync` → parse the
  project workspace, upsert changed nodes/edges into Neo4j, prune deleted files, return a summary.
- Nodes: `Repository`, `File` (with `hash`), `Function` (`signatureId`). Edges: `CONTAINS`,
  `DEFINES`, `CALLS` (best-effort by name). All carry `projectId` + `updatedAt` (Level 10 §3–4).
- Incremental: unchanged files (same content hash) are skipped; re-runs converge (`MERGE`).
- `GraphUpdated` event emitted after a successful sync (Level 10 §5, feeds M13 cache-busting).

## 2. Design decisions
- **D1 — Parser abstraction, stdlib v1 (deviation from Level 10's named tree-sitter).** A
  `LanguageParser` protocol with a Python parser (stdlib `ast`, accurate) and a TS/JS parser
  (lightweight regex, heuristic). Rationale: keeps M12 fully offline + hermetically testable with no
  native grammar toolchain. tree-sitter can replace either parser behind the same protocol later
  (Level 10 KG1) with no change to the sync/store layers.
- **D2 — Neo4j write only; read path deferred.** M12 is the parse→upsert→prune pipeline. The Level 10
  §6 traversals + Redis cache (§7) are M13.
- **D3 — Store behind a protocol.** `GraphStore` (protocol) + `Neo4jGraphStore` (Cypher `MERGE`).
  `neo4j_store` is **imported lazily** (only at request time) so `app.main` and all offline tests
  import without the `neo4j` driver present; unit tests use an in-memory fake store.
- **D4 — Parse input = the project workspace dir** (`WORKSPACE_ROOT/{projectId}`, shared with M10).
  Actually **populating** that tree (git clone/checkout) has no mechanism yet and stays **deferred**
  (a later DevOps/clone milestone); M12 parses whatever files are present.
- **D5 — `signatureId` = `sha1(repositoryId:path:qualname)`** — stable across line moves (line
  numbers are properties, not identity). `CALLS` targets are resolved by function *name* within the
  project (Level 10 accepts best-effort call edges; precise resolution is a later refinement).
- **D6 — Gateway orchestrates + emits; ai-engine computes.** Mirrors M8: ai-engine does the parse +
  Neo4j write and returns a summary; api-gateway authorizes, triggers, and emits `GraphUpdated`.
- **D7 — Synchronous inline sync (no BullMQ yet).** BullMQ is still deferred (M9); the endpoint runs
  the sync in a threadpool. Large-repo/background queueing is a later hardening step.

## 3. Functional requirements
- FR-1 ai-engine `POST /internal/graph/sync {projectId, repositoryId, repositoryName?,
  defaultBranch?, rootPath?}` parses the tree and returns `{filesScanned, filesChanged, filesDeleted,
  functionsUpserted}`.
- FR-2 Only `.py/.ts/.tsx/.js/.jsx` files are parsed; `.git`, `node_modules`, `.venv`, `dist`,
  `build`, `.rudra-workspaces` are ignored; files > 1 MiB skipped.
- FR-3 Unchanged files (existing `File.hash` == new hash) are not re-parsed.
- FR-4 Changed/new files: `File` upserted; its `Function` nodes replaced; `DEFINES` + `CALLS` edges
  re-created idempotently.
- FR-5 Files present in the graph but absent from the tree are pruned (functions detached-deleted).
- FR-6 Gateway `POST /repositories/:id/sync` requires MEMBER role; emits `GraphUpdated` with the
  summary; returns the summary.

## 4. Non-functional requirements
- **Idempotent:** re-running sync with no changes yields `filesChanged: 0` and no graph mutation.
- **Tenancy:** every node carries `projectId`; all queries are project-scoped.
- **Offline + hermetic tests:** parsers + sync run against an in-memory fake store; the real Neo4j
  path is exercised by an integration test that auto-skips when Neo4j is unavailable.
- **Non-blocking:** the async endpoint offloads the synchronous parse/write to a threadpool.

## 5. Files to create / change
**ai-engine:** `pyproject.toml` (+`neo4j`); `app/core/config.py` (`NEO4J_USER/PASSWORD`,
`WORKSPACE_ROOT`); `app/graph/{__init__,models,store,neo4j_store,sync}.py`;
`app/graph/parser/{__init__,base,python_parser,typescript_parser}.py`; `app/api/graph.py`;
`app/main.py` (mount); `tests/test_graph_parser.py`, `tests/test_graph_sync.py`,
`tests/test_graph_route.py`, `tests/test_graph_neo4j_integration.py` (skipped offline).
**api-gateway:** `src/lib/ai-engine.client.ts` (`syncGraph`); `src/modules/repositories/*`
(sync route/controller/service); `src/app.ts` (pass aiEngine to repo routes); tests.

## 6. Database changes
None in Postgres. Graph state (incl. `File.hash`) lives in Neo4j.

## 7. Backend
`GraphSyncService(store)` walks the root, hashes files, diffs against `store.get_file_hashes`, and in
two passes upserts files+functions then resolves `CALLS` (so callees inserted later in the run are
found). `Neo4jGraphStore` implements the store with `MERGE` Cypher + composite indexes. The gateway
`RepositoriesService.syncGraph` authorizes, calls ai-engine, and emits `GraphUpdated`.

## 8. Frontend
None (Knowledge Graph explorer is M26).

## 9. AI
This is the ai-engine `graph/` module (Level 4 §6). The Context Builder (Level 10 §8) consuming these
traversals arrives with the roles/orchestration milestones.

## 10. Acceptance criteria
- [ ] Python + TS files parse into files/functions/call-names (unit-tested via fake store).
- [ ] Second sync with no changes → `filesChanged: 0`, no writes.
- [ ] Editing a file re-parses only it; deleting a file prunes its nodes.
- [ ] `github.readRepo`-style token not needed — sync reads the local workspace tree.
- [ ] `/internal/graph/sync` requires `X-Internal-Token` (401 without).
- [ ] Gateway `POST /repositories/:id/sync` enforces MEMBER, emits `GraphUpdated`, returns summary.
- [ ] Neo4j integration test passes when a DB is available; skips cleanly otherwise.

## 11. Manual testing
```bash
make up   # starts Neo4j
# populate a workspace: .rudra-workspaces/<projectId>/... (clone deferred)
curl -sX POST localhost:4000/api/v1/repositories/<repoId>/sync -H "cookie: ..." -H "x-csrf-token: ..." | jq
# Neo4j browser (http://localhost:7474):
#   MATCH (f:File {projectId:$pid})-[:DEFINES]->(fn:Function) RETURN f.path, fn.name LIMIT 25;
```

## 12. Definition of Done
- [ ] Acceptance criteria met; ruff + pytest green (offline suite); vitest + typecheck green.
- [ ] `uv sync` installs `neo4j`; mypy clean with the driver present.

## 13. Rollback
Remove `app/graph/` + `app/api/graph.py` mount and the `neo4j` dep; drop the gateway sync route and
`syncGraph`. No Postgres migration to revert; the Neo4j graph is a rebuildable derived index.
