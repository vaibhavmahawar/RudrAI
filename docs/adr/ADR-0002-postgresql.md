# ADR-0002 — PostgreSQL as the primary system-of-record

- **Status:** Accepted
- **Date:** 2026-07-01
- **Deciders:** Core team
- **Related:** Level 2 driver D1; Level 1 principle P1 (one data model)

## Context

Principle P1 ("one data model") and driver D1 require a single durable source of truth for
the platform's core entities: users, organizations, projects, repositories, agent
configurations, conversations, tool-call records, and the **append-only event/audit log**
(P2). These are highly relational, require transactional integrity (e.g. an approval must
atomically record an event and update state), and must survive restarts.

## Decision

Use **PostgreSQL** as the primary system-of-record for all durable, relational platform
data. It also hosts semantic-memory vectors via the **pgvector** extension
([ADR-0005](ADR-0005-pgvector.md)), keeping embeddings next to the rows they describe.

## Alternatives considered

| Option | Why rejected |
|--------|--------------|
| **MongoDB (document store)** | Core data is deeply relational (users→orgs→projects→repos→conversations→events). Enforcing referential integrity and multi-entity transactions in a document DB fights the tool. Ad-hoc schema flexibility is not a need here. |
| **Firebase / Firestore** | Managed, cloud-coupled, and hard to self-host — directly violates P3 (self-hostable via Compose). Also weak for complex relational queries and analytics over the event log. |
| **MySQL / MariaDB** | Viable, but Postgres has stronger support for JSONB, rich indexing (GIN/partial/expression), and — decisively — the **pgvector** extension, which lets us avoid a separate vector service (D3). |
| **SQLite** | Great for local dev, but single-writer and weak concurrency make it unfit for the multi-service, event-heavy runtime. |

## Consequences

**Positive**

- One transactional truth; multi-entity operations (event + state change) are atomic.
- pgvector co-location means one fewer service to run and reason about (supports D3).
- Rich indexing and SQL make the event/audit log directly queryable for observability.
- Mature, battle-tested, trivially containerized.

**Negative / costs**

- Not the right store for high-relationship *traversal* queries → that's why Neo4j exists for
  the code graph ([ADR-0004](ADR-0004-neo4j.md)).
- Not for ephemeral high-churn data → that's Redis ([ADR-0003](ADR-0003-redis.md)).
- Schema migrations must be disciplined (Prisma/Alembic; migration best-practices apply).

## When this stops being enough

- **Write throughput / event volume** outgrows a single node → partition the event log,
  move events to an append-optimized store, or add read replicas.
- **Vector scale** (millions of embeddings, strict latency SLOs) makes pgvector the
  bottleneck → migrate embeddings to a dedicated vector DB (see ADR-0005's exit condition).
- **Analytical load** competes with transactional load → introduce a warehouse/OLAP replica.
