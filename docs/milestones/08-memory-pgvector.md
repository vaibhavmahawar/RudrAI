# Milestone 8 — Memory (pgvector)

| | |
|---|---|
| **Milestone** | 8 — Memory (pgvector) |
| **Status** | Implemented |
| **Estimated effort** | 3–4 days |
| **Depends on** | [Milestone 5](05-ai-gateway.md) |
| **Levels referenced** | [3](../architecture/level-3-tech-stack.md), [5](../db/level-5-database-design.md), [6](../api/level-6-api-contracts.md), [8](../architecture/level-8-ai.md), [11](../architecture/level-11-multi-agent.md), [ADR-0005](../adr/ADR-0005-pgvector.md) |

> **Semantic memory.** Add the `embeddings` table (pgvector), an embedding seam on ai-engine, and a
> project-scoped **index + search** API. Content is embedded through the M5 provider abstraction
> (Mock offline), stored as `vector(1536)` with an **HNSW cosine** index, and de-duplicated by
> **contentHash** so unchanged content is never re-embedded. This is the retrieval substrate the
> Context Builder (Level 8 §4) and UI search read from.

---

## 1. Goal
- `Embedding` model + `SourceType` enum; pgvector column + raw **HNSW** index (Level 5 §7).
- ai-engine **`POST /internal/embeddings`**: `{ model, texts }` → `{ model, provider, dim, vectors }`
  (vectors only — stateless, like render/complete).
- Gateway **`POST /projects/:id/memory/index`**: upsert embeddings with `contentHash` dedup.
- Gateway **`GET /projects/:id/search`**: embed the query, ANN cosine search, return top-k with scores + snippets (Level 6 §4.5).

## 2. Design decisions
- **D1 — Gateway owns storage.** Prisma/gateway owns Postgres (Level 5 §1); ai-engine stays
  stateless (M7 §2). ai-engine returns vectors; the gateway computes `contentHash` and upserts.
  This reinterprets Level 6 §6.1's "enqueues/updates embeddings" as *the gateway* doing the write.
- **D2 — Synchronous embedding in M8.** Level 8 §5 specifies a BullMQ job queue; that lands in
  M9 and repo-sync/doc triggers in M12. M8 exposes an explicit **index** endpoint and embeds
  inline. The service is written so a queue can wrap it later without changing the contract.
- **D3 — `content` column added (deviation from Level 5 §8).** The canonical `embeddings` model
  omits stored content, but Level 6 `/search` must return a `snippet`. We add `content String`
  so snippets are returned without a second round-trip to the source. Recorded here + in the schema.
- **D4 — Fixed `vector(1536)`, default model `mock`.** Dimension is fixed at launch (Level 8 DB1).
  `EMBEDDING_MODEL` (gateway env, default `mock`) selects the model; `mock` yields deterministic
  offline vectors so the whole path works with no API keys.
- **D5 — Extension via init SQL + migration guard.** `infra/db/001-extensions.sql` already runs
  `CREATE EXTENSION vector` on first DB init; the migration also runs `CREATE EXTENSION IF NOT
  EXISTS vector` so `migrate deploy` is safe on pre-existing volumes.

## 3. Functional requirements
- FR-1 `SourceType { CODE DOC MESSAGE APISPEC }`; `Embedding` per Level 5 §6.19 + `content`.
- FR-2 ai-engine `POST /internal/embeddings` (token-guarded) → vectors + provider + dim; unknown
  model → `400`; provider without embeddings (Anthropic) → `502`.
- FR-3 `POST /projects/:id/memory/index` `{ items:[{sourceType, sourceId, content}] }` → for each
  item compute `contentHash`; if it matches the stored row → **skip**; else embed + upsert on
  `(projectId, sourceType, sourceId, model)`. Returns `{ indexed, skipped }`.
- FR-4 `GET /projects/:id/search?q=&sourceType?=&limit?=` → embed `q`, HNSW cosine ANN, return
  `{ data:[{sourceType, sourceId, score, snippet}], nextCursor:null }` (Level 6 §4.5).
- FR-5 Tenancy: both routes resolve project → org and require membership; mutations require CSRF.

## 4. Non-functional requirements
- **Dedup / idempotent:** re-indexing identical content is a no-op (contentHash).
- **Offline:** default `mock` model → deterministic 1536-dim vectors; tests never hit the network.
- **No secrets embedded** (authoring rule, Level 8 §5) — caller supplies only content to index.
- **Raw SQL only for the vector column:** Prisma can't type `Unsupported`; insert/search use
  `$executeRawUnsafe`/`$queryRawUnsafe` with **parameterized** values (no interpolation of inputs).

## 5. Files to create / change
**db:** `schema.prisma` (`SourceType`, `Embedding`, `Project.embeddings`); migration `…_embeddings`.
**ai-engine:** `app/api/embeddings.py` (router), `app/main.py` (mount).
**api-gateway:** `lib/ai-engine.client.ts` (`embed()`); `modules/memory/*` (5 files); `config/env.ts`
(`EMBEDDING_MODEL`); register in `app.ts`.
**contracts:** `openapi.internal.yaml` (`/embeddings`), `openapi.public.yaml` (`/search`, `/memory/index`).
**env:** `.env`, `.env.example` (`EMBEDDING_MODEL`).
**tests:** pytest embed route; gateway `memory.service.test.ts`, `memory.integration.test.ts`
(fake embed + live pgvector), `ai-engine.client` embed test.

## 6. Database changes
```prisma
enum SourceType { CODE DOC MESSAGE APISPEC }

model Embedding {
  id          String     @id @default(cuid())
  projectId   String
  sourceType  SourceType
  sourceId    String
  model       String
  dim         Int
  contentHash String
  content     String                              // deviation from Level 5 §8 (enables snippets)
  embedding   Unsupported("vector(1536)")
  project     Project    @relation(fields: [projectId], references: [id])
  createdAt   DateTime   @default(now())
  updatedAt   DateTime   @updatedAt
  @@unique([projectId, sourceType, sourceId, model])
  @@index([projectId, sourceType])
}
```
Migration appends (after the generated DDL):
```sql
CREATE EXTENSION IF NOT EXISTS vector;
CREATE INDEX "Embedding_embedding_hnsw" ON "Embedding"
  USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);
```

## 7. Backend
`MemoryService.index` loops items: `sha256(content)`; `findExisting(...)`; skip on hash match; else
`aiEngine.embed([content])` → `repo.upsertVector(...)` (raw `INSERT … ON CONFLICT … DO UPDATE`,
`$9::vector`). `MemoryService.search` embeds `q` then `repo.search(...)` — raw
`ORDER BY embedding <=> $vec` with `1 - (embedding <=> $vec)` as cosine score, project-scoped, with
an optional `sourceType` filter and a clamped `limit`. If ai-engine is unreachable → `502`.

## 8. Frontend
None this milestone (backend + API only, per Level 6/7 — search is server state, not a tab). A
Memory/Search UI arrives with the Dashboard/Timeline work (M22+). Manual test via curl in §11.

## 9. AI
`app/api/embeddings.py` mounts a token-guarded router that resolves the model to a provider
(`build_registry`) and calls `provider.embed`. Mock is deterministic (1536 dims); OpenAI uses
`text-embedding-3-small`; Anthropic raises (no embeddings). No DB access in ai-engine.

## 10. Acceptance criteria
- [ ] `/internal/embeddings` requires `X-Internal-Token`; `mock` → 1536-dim vectors.
- [ ] Index 2 items → `{ indexed: 2, skipped: 0 }`; re-index same → `{ indexed: 0, skipped: 2 }`.
- [ ] Editing an item's content re-embeds (hash changes) and overwrites the row (no duplicate).
- [ ] Search returns the most similar item first with a `score` in [0,1] and a `snippet`.
- [ ] `sourceType` filter narrows results; `limit` is honored and clamped.
- [ ] Cross-tenant index/search → `403`; unauthenticated → `401`.

## 11. Manual testing
```bash
# index
curl -sX POST localhost:4000/api/v1/projects/$PID/memory/index \
  -H "cookie: $SID" -H "x-csrf-token: $CSRF" -H 'content-type: application/json' \
  -d '{"items":[{"sourceType":"DOC","sourceId":"readme","content":"Rudra runs autonomous engineering"}]}'
# search
curl -s "localhost:4000/api/v1/projects/$PID/search?q=autonomous%20engineering&limit=5" -H "cookie: $SID"
```

## 12. Definition of Done
- [ ] Acceptance criteria met; pytest (embed) + gateway unit/integration green (offline mock).
- [ ] ruff/mypy clean (ai-engine); typecheck + lint clean (TS); migration applies with HNSW index.
- [ ] OpenAPI (public + internal) updated.

## 13. Rollback
Drop `Embedding` + `SourceType` (down migration; leave the `vector` extension). Remove the memory
module, the ai-engine embeddings router, and `embed()`. No other table references embeddings.
