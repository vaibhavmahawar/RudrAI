# ADR-0004 — Neo4j for the code knowledge graph

- **Status:** Accepted
- **Date:** 2026-07-01
- **Deciders:** Core team
- **Related:** Level 2 driver D5; Level 1 principle P5 (structure over strings); Level 10

## Context

RudraAI's differentiator (Level 1 §6) is a **first-class code knowledge graph**: agents
should reason over the *structure* of a codebase, not just retrieve text. The natural
questions are traversals:

- "Which endpoints call this function?"
- "If I change this table, which functions and APIs are affected?" (blast-radius)
- "Which developer last touched every function reachable from this route?"

The entities and relationships are:

```
Repository ──contains──▶ File ──defines──▶ Function ──calls──▶ Function
Function ──exposes──▶ API ──reads/writes──▶ Database(Table)
Developer ──authored──▶ Function
```

These are multi-hop, variable-depth relationship queries — the exact workload relational
joins handle poorly as depth grows.

## Decision

Use **Neo4j** as a dedicated graph store for the code knowledge graph. Nodes reference their
Postgres counterparts by ID (e.g. a `Repository` node carries the Postgres `repository_id`)
so the graph augments, and never forks, the system-of-record (P1). Query with **Cypher**.
Modeling, traversal, update, and caching details are specified in [Level 10](../architecture/level-10-knowledge-graph.md).

## Alternatives considered

| Option | Why rejected |
|--------|--------------|
| **Recursive queries in PostgreSQL (CTEs) / a self-referential table** | Works for shallow, fixed-depth relations but becomes slow and unreadable for variable-depth traversal and blast-radius queries; the graph is a second-class citizen, undermining P5. |
| **A vector store alone (pgvector) for "code understanding"** | Similarity ≠ structure. Retrieval finds *similar* code, not *dependency* relationships. pgvector and Neo4j are complementary, not substitutes (pgvector = memory, Neo4j = structure). |
| **Other graph DBs (Dgraph, JanusGraph, ArangoDB, Memgraph)** | All viable; Neo4j chosen for maturity, Cypher's readability, first-class Docker image (D3), and the strongest ecosystem/tooling for a portfolio project. Memgraph noted as a Cypher-compatible performance alternative for the exit condition. |
| **In-memory graph library (e.g. graphology) in a service** | No durable storage, no query language, doesn't scale beyond one process; reinvents a database. |

## Consequences

**Positive**

- Traversal and blast-radius queries are natural, fast, and readable (Cypher).
- Delivers the product's core differentiator as real infrastructure, not a bolt-on.
- Clean separation: Postgres = truth, Neo4j = structural index that references it.

**Negative / costs**

- A third data store to run and keep in sync (D3 cost accepted at single-node scale).
- **Sync obligation:** the graph must be rebuilt/updated from repo state; the trigger
  strategy (on-commit vs on-demand vs incremental) is Level 10 open question A4.
- Two query languages in the codebase (SQL + Cypher).

## When this stops being enough

- Graph fits comfortably in memory and traversals are shallow → a Postgres recursive-CTE
  approach could remove a service (revisit if the graph stays small).
- Write/traversal throughput at scale exceeds a single Neo4j node → evaluate Memgraph or a
  clustered deployment (out of scope for the no-Kubernetes v1).
