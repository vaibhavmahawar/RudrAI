# ADR-0005 — pgvector (in PostgreSQL) for semantic memory

- **Status:** Accepted
- **Date:** 2026-07-01
- **Deciders:** Core team
- **Related:** Level 2 drivers D1, D3; Level 1 principles P1, P3; Levels 8, 10

## Context

Agents need **semantic memory**: given a query, find the most relevant code chunks, docs, or
prior conversation turns by vector similarity. This requires storing embeddings and running
approximate-nearest-neighbor (ANN) search. The question is *where* the vectors live.

RudraAI already commits to PostgreSQL as the system-of-record (ADR-0002) and to
self-hostability via Compose (P3/D3). The source objects being embedded (files, docs,
messages) already have rows in Postgres.

## Decision

Use the **pgvector** extension inside the existing PostgreSQL instance for all embeddings.
Vectors are stored in columns/tables that reference their source rows by foreign key, so an
embedding is never divorced from its source-of-truth (P1). ANN indexes (HNSW / IVFFlat) are
configured per the access pattern; specifics in [Level 8](../architecture/level-8-ai.md).

## What gets embedded (summary; detailed in Level 8)

| Content | Embedded? | Refresh trigger (detail in Level 8 / Q3) |
|---|---|---|
| Code (functions/files) | ✅ | On repository sync / commit |
| API specs & documentation | ✅ | On doc change |
| Conversation history | ✅ | On message finalize |
| Ephemeral/streaming tokens | ❌ | never (transient) |

## Alternatives considered

| Option | Why rejected (for v1) |
|--------|-----------------------|
| **Dedicated vector DB (Pinecone/Weaviate/Qdrant/Milvers)** | Adds a service (violates D3's "keep it small") and, for hosted options, cloud coupling (violates P3). Their advantage — massive scale + advanced ANN — is not needed at portfolio scale. Qdrant/Weaviate noted as the exit-condition target. |
| **In-Postgres, no extension (store vectors as arrays, compute in SQL)** | No ANN index → full scans; unusable beyond tiny datasets. |
| **Elasticsearch/OpenSearch kNN** | Another heavy service; better when you also need full-text + vector hybrid at scale — not a v1 need. |
| **FAISS in-process** | No persistence, no multi-service sharing, reinvents storage; would still need Postgres for the source rows. |

## Consequences

**Positive**

- **One fewer service** to run, back up, and secure (D3); one connection, one backup story.
- Embeddings live transactionally beside their source rows (P1) — no cross-store consistency
  problem between "the doc" and "the doc's vector."
- Hybrid queries (SQL filters + vector similarity) in a single query.

**Negative / costs**

- pgvector's ANN performance trails specialized engines at very large scale.
- Heavy vector workloads compete with transactional load on the same Postgres instance
  (mitigation: can move to a dedicated Postgres replica before a full vector-DB migration).
- Index tuning (HNSW params) is on us.

## When this stops being enough

- Embedding count reaches the **millions** with strict p99 latency SLOs → migrate vectors to
  a dedicated store (Qdrant/Weaviate), keeping source rows in Postgres.
- Vector query load degrades transactional performance → first isolate onto a dedicated
  Postgres replica; if still insufficient, then migrate.
- Need advanced ANN features (filtered HNSW at scale, multi-vector, quantization) beyond
  pgvector's capabilities → dedicated vector DB.
