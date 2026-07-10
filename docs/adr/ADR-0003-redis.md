# ADR-0003 — Redis for cache, sessions, rate-limiting, pub/sub, and queue

- **Status:** Accepted
- **Date:** 2026-07-01
- **Deciders:** Core team
- **Related:** Level 2 driver D2; Level 1 principles P2, P3

## Context

Several needs are ephemeral, high-churn, and latency-sensitive rather than durable
system-of-record data: login sessions, rate-limit counters, cached lookups, live token
streaming to the browser, and background job coordination (e.g. graph indexing, embedding
refresh). Putting these in Postgres would add write pressure and latency for data that is
either rebuildable or short-lived.

## Decision

Use **Redis** for exactly these five, non-durable concerns:

1. **Sessions** — server-side session store keyed by session id.
2. **Rate limiting** — per-user/per-IP counters with TTLs.
3. **Cache** — hot, rebuildable lookups (e.g. resolved permissions, small query results).
4. **Pub/Sub** — fan-out of streaming tokens and live events to `api-gateway` SSE consumers.
5. **Job queue** — background jobs (graph sync, embedding updates) via a Redis-backed queue
   (e.g. BullMQ); broker choice revisited in Level 9 (open question A2).

### What must **never** go into Redis

- Anything that is a source of truth (users, projects, events, tool-call records) → Postgres.
- Long-lived agent memory that must survive restarts → Postgres/pgvector. Redis may hold a
  *short-TTL cache* of memory lookups, never the authoritative copy.
- Anything requiring transactional integrity across multiple entities.

## Alternatives considered

| Option | Why rejected |
|--------|--------------|
| **Do it all in Postgres** | Adds write load and latency for rebuildable/ephemeral data; no native pub/sub for low-latency streaming fan-out; TTL/expiry is manual. |
| **In-memory (per-process) cache only** | Doesn't work across multiple services/replicas; sessions and rate limits must be shared; loses cross-service pub/sub. |
| **Dedicated broker (RabbitMQ/Kafka) for the queue** | Overkill at single-node portfolio scale (D3); another service to operate. Redis-backed queue is sufficient now; documented upgrade path exists. |
| **Memcached** | Cache-only; lacks pub/sub, data structures, and persistence options Redis offers. |

## Consequences

**Positive**

- Sub-millisecond ephemeral operations; native TTLs; native pub/sub for streaming (D2).
- One dependency covers five concerns → fewer moving parts (D3).

**Negative / costs**

- Redis is not durable by default; anything critical must live in Postgres. This is a
  **discipline requirement**, encoded in the "never" list above and referenced by later Levels.
- Pub/Sub is fire-and-forget; guaranteed delivery of events is provided by the Postgres event
  store, with Redis as the *live* (best-effort) channel.

## When this stops being enough

- **Queue guarantees** (exactly-once, durable retries, ordering across partitions) become
  required → move the queue to a dedicated broker (RabbitMQ/Kafka), keep Redis for cache.
- **Streaming fan-out** across many nodes needs stronger semantics → Redis Streams or a
  dedicated event bus.
- **Memory footprint** of cached data grows unbounded → tiered caching / eviction policy review.
