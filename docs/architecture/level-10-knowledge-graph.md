# Level 10 — Knowledge Graph

| | |
|---|---|
| **Product** | Rudra AI — *Autonomous Engineering Platform* |
| **Document** | Level 10 — Knowledge Graph |
| **Status** | Draft |
| **Version** | 0.1 |
| **Last updated** | 2026-07-01 |
| **Depends on** | [Level 2](level-2-architecture.md), [Level 5](../db/level-5-database-design.md), [ADR-0004](../adr/ADR-0004-neo4j.md), [Level 8](level-8-ai.md) |
| **Consumed by** | [Level 8 (context)](level-8-ai.md), [Level 11 (Roles)](level-11-multi-agent.md), [Level 12 (UI)](../frontend/level-12-ui.md) |

> **Purpose.** The code knowledge graph is Rudra AI's differentiator (Level 1 §6). This Level
> specifies exactly what lives in Neo4j: node labels, edge types, properties, how it's built
> and kept in sync, the traversal/query patterns, and caching. Resolves **Q2/A4** (sync
> trigger), **API3** (REST vs GraphQL), **FE1** (viz lib).

---

## 1. Resolved decisions

| Q | Decision | Rationale |
|---|---|---|
| **Q2 / A4** — sync trigger | **Incremental on repo sync**, triggered by a manual/scheduled `POST …/repositories/:id/sync` and (later) GitHub webhooks; a background job diffs and updates only changed nodes | Full rebuilds don't scale; commit-webhook realtime is a later add. |
| **API3** — query interface | **REST endpoints** with a constrained query DSL (not open Cypher to clients) | Safety: never expose raw Cypher to the browser; predefined traversals cover v1 needs. |
| **FE1** — visualization | **Cytoscape.js** | Mature, performant for medium graphs, good layout algorithms. |

## 2. What the graph is (and is not)

- **Is:** the structural index of a codebase — how code elements relate (calls, exposes,
  reads/writes). Used for context building (Level 8) and blast-radius analysis.
- **Is not:** the source of truth for entities (that's Postgres, Level 5) or a similarity
  index (that's pgvector). Every graph node references its Postgres/natural id (P1).

## 3. Node labels & properties

| Label | Key property | Other properties | Postgres link |
|---|---|---|---|
| `Repository` | `repositoryId` | `name`, `defaultBranch` | `repositories.id` |
| `File` | `path` (+`repositoryId`) | `language`, `size`, `hash` | natural key |
| `Function` | `signatureId` | `name`, `startLine`, `endLine`, `visibility` | natural key |
| `API` | `route` (+`method`) | `handlerFunctionId` | maps to code |
| `Table` | `tableName` | `schema` | Level 5 schema / target DB |
| `Developer` | `email` | `name` | `users.email` (if internal) |

All nodes carry `projectId` for tenancy scoping and `updatedAt` for staleness.

## 4. Relationships (edges)

```mermaid
flowchart LR
    R["Repository"] -->|CONTAINS| F["File"]
    F -->|DEFINES| Fn["Function"]
    Fn -->|CALLS| Fn2["Function"]
    Fn -->|EXPOSES| A["API"]
    Fn -->|READS| T["Table"]
    Fn -->|WRITES| T
    Dev["Developer"] -->|AUTHORED| Fn
```

| Edge | From → To | Properties |
|---|---|---|
| `CONTAINS` | Repository → File | — |
| `DEFINES` | File → Function | — |
| `CALLS` | Function → Function | `count?` |
| `EXPOSES` | Function → API | — |
| `READS` / `WRITES` | Function → Table | — |
| `AUTHORED` | Developer → Function | `lastCommitAt` |

## 5. Build & sync pipeline (Q2/A4)

```mermaid
flowchart LR
    Trig["sync trigger\n(POST /repositories/:id/sync\nor webhook later)"] --> Job["BullMQ job (Level 9)"]
    Job --> Parse["Parse repo:\ntree-sitter → files/functions/calls/APIs"]
    Parse --> Diff["Diff vs current graph\n(by hash / signature)"]
    Diff --> Upsert["Upsert changed nodes/edges\n(Cypher MERGE)"]
    Upsert --> Prune["Remove deleted nodes/edges"]
    Upsert --> Embed["Enqueue embeddings\nfor changed code (Level 8)"]
    Upsert --> Ev["Emit GraphUpdated event"]
```

- **Parsing:** language-aware (tree-sitter) extraction of files, functions, call edges, and
  route/handler mappings. Language coverage grows per milestone (start: TS/JS + Python).
- **Incremental:** only changed files (by content hash) are re-parsed; unchanged subgraphs are
  left intact. This is the A4 decision — no full rebuild per sync.
- **Idempotent writes:** Cypher `MERGE` on key properties so re-runs converge.

## 6. Query patterns (the value)

Exposed via REST (API3) as predefined, parameterized traversals — never raw client Cypher:

| Endpoint (under `/projects/:id/graph`) | Cypher shape | Use |
|---|---|---|
| `GET /search?q=` | fuzzy match on name/path | find a node |
| `GET /functions/:id/callers` | `MATCH (c)-[:CALLS]->(f)` | who calls this |
| `GET /functions/:id/callees` | `MATCH (f)-[:CALLS]->(c)` | what it calls |
| `GET /tables/:name/impact` | variable-depth `CALLS*` from writers | **blast radius** of a schema change |
| `GET /apis/:route/dependencies` | `EXPOSES`←`Function`→`READS/WRITES` | what an endpoint touches |
| `GET /overview` | counts + top-connected nodes | graph dashboard (Level 12) |

**Example (blast radius):**
```cypher
MATCH (t:Table {tableName:$name, projectId:$pid})<-[:WRITES|READS]-(f:Function)
MATCH path = (caller:Function)-[:CALLS*0..4]->(f)
RETURN DISTINCT caller.name, length(path) AS distance
ORDER BY distance;
```

## 7. Caching

- Hot, expensive traversals (e.g. `overview`, common blast-radius queries) are cached in
  **Redis** with a short TTL and a cache key including the graph's `updatedAt` watermark;
  a `GraphUpdated` event busts the relevant keys.
- Cache is **derived/rebuildable** (never a source of truth) — consistent with the Redis
  "never" list (Level 3 §4).

## 8. How the graph feeds the AI (link to Level 8)

The Context Builder queries scoped traversals for the entities a step touches (e.g. "the
functions/tables related to the notification module") and injects a compact structural summary
into the prompt. This is what lets a role reason about *dependencies*, not just *similar text*
— the core differentiator.

## 9. Open questions

| # | Question | Resolved in |
|---|---|---|
| KG1 | Language coverage roadmap beyond TS/Python? | later milestones |
| KG2 | Store call-graph edge weights / frequency for ranking? | perf/relevance milestone |
| KG3 | GitHub webhook-driven realtime sync — which milestone? | GitHub tool / later |

## 10. Changelog

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-07-01 | Initial draft: node labels + properties, edge types, incremental build/sync pipeline, predefined REST traversal catalog (incl. blast-radius Cypher), Redis caching with watermark busting, AI context linkage. Resolves Q2/A4, API3, FE1. |
