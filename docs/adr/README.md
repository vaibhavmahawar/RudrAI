# Architecture Decision Records (ADRs)

An ADR captures a single significant, hard-to-reverse decision: its **context**, the
**decision**, the **alternatives** we rejected and why, the **consequences**, and — critically
for a system meant to grow — **when this decision stops being enough**.

## Format

Each ADR is one file, `ADR-000N-short-slug.md`, following a MADR-style template:

1. **Status** — Proposed / Accepted / Superseded (by ADR-XXXX)
2. **Context** — the forces and constraints (traced to Level 1 principles / Level 2 drivers)
3. **Decision** — what we chose, stated plainly
4. **Alternatives considered** — each option + why it lost
5. **Consequences** — positive, negative, and follow-on obligations
6. **When this stops being enough** — the signal that triggers a revisit

## Index

| ADR | Title | Status | Related driver |
|-----|-------|--------|----------------|
| [0001](ADR-0001-polyglot-backend.md) | Polyglot backend: TypeScript + Python/FastAPI | Accepted | D6 |
| [0002](ADR-0002-postgresql.md) | PostgreSQL as the primary system-of-record | Accepted | D1 |
| [0003](ADR-0003-redis.md) | Redis for cache, sessions, rate-limiting, pub/sub, queue | Accepted | D2 |
| [0004](ADR-0004-neo4j.md) | Neo4j for the code knowledge graph | Accepted | D5 |
| [0005](ADR-0005-pgvector.md) | pgvector (in Postgres) for semantic memory | Accepted | D1, D3 |
| [0006](ADR-0006-docker-compose.md) | Docker + Docker Compose for packaging & deployment | Accepted | D3 |
| [0007](ADR-0007-tsx-runtime.md) | TypeScript services run from source under `tsx` in v1 images | Accepted | D3, D6 |
