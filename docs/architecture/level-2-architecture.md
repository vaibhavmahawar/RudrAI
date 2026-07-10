# Level 2 — Architecture

| | |
|---|---|
| **Document** | Level 2 — Architecture |
| **Status** | Draft |
| **Version** | 0.1 |
| **Last updated** | 2026-07-01 |
| **Depends on** | [Level 1 — Product Vision](../00-overview/product-vision.md) |
| **Consumed by** | Levels 3–15; all ADRs |

> **Purpose.** Level 2 fixes the *shape* of the system: the services, their boundaries, the
> data stores, and how everything communicates — *before any code is written*. It answers
> the "why this technology" questions at a decision level; the operational deep dives live in
> [Level 3](level-3-tech-stack.md). Every choice here is backed by an [ADR](../adr/).

---

## 1. Architectural drivers

Traced directly from the Level 1 principles. These are the forces the architecture must
satisfy; when principles conflict, the earlier one wins.

| # | Driver | Source principle | Architectural implication |
|---|--------|------------------|---------------------------|
| D1 | One shared data model across orchestration, traces, evals, memory, graph | P1 One data model | A single primary system-of-record (Postgres) + specialized stores that reference it by ID |
| D2 | Everything that happens is a replayable event | P2 Everything is an event | An append-only event store + pub/sub for streaming |
| D3 | Runs on one machine via Docker Compose | P3 Self-hostable | No managed-cloud-only dependencies; every component has an OSS container |
| D4 | Tools are permissioned, timed, retried, audited | P4 Safe by construction | Tool execution isolated in a dedicated MCP runtime service with its own boundary |
| D5 | Structural understanding of code, not just text | P5 Structure over strings | A first-class graph store (Neo4j) alongside vector memory |
| D6 | AI ecosystem access without compromising API/web ergonomics | P7 Boring where it can be | Polyglot: TypeScript for API/web/tooling, Python for the AI layer |

## 2. System context (C4 — Level 1)

```mermaid
flowchart TB
    Dev(["👤 Developer / Platform Engineer"])
    Reviewer(["👤 Reviewer"])
    subgraph RudraAI["RudraAI Platform (self-hosted)"]
        Sys["RudraAI"]
    end
    Models["LLM Providers\n(OpenAI, Anthropic, local)"]
    GitHub["GitHub\n(repos, PRs)"]
    Dev -->|defines agents, runs, reviews| Sys
    Reviewer -->|approves / blocks actions| Sys
    Sys -->|prompts / embeddings| Models
    Sys -->|read repos, open PRs| GitHub
```

RudraAI is a self-hosted platform. Its only hard external dependencies are **LLM providers**
(pluggable, incl. local models) and **GitHub** (for the Git tool). Everything else runs in
the Compose stack.

## 3. Container / service topology (C4 — Level 2)

```mermaid
flowchart TB
    subgraph Client
        Web["web (React + Vite)\nSPA"]
    end
    subgraph Backend
        API["api-gateway (Node/TS, Fastify)\nauth · users · projects · BFF · SSE"]
        MCP["mcp-runtime (Node/TS)\ntool registry · execution · permissions"]
        AI["ai-engine (Python/FastAPI)\nagents · model gateway · embeddings · evals"]
    end
    subgraph Data
        PG[("PostgreSQL + pgvector\nsystem-of-record + memory")]
        Redis[("Redis\ncache · sessions · rate-limit · pub/sub · queue")]
        Neo[("Neo4j\ncode knowledge graph")]
    end
    Web -->|REST + SSE| API
    API -->|REST| AI
    API -->|REST| MCP
    AI -->|tool calls REST| MCP
    AI --> PG
    AI --> Neo
    AI --> Redis
    API --> PG
    API --> Redis
    MCP --> PG
    MCP --> Redis
    MCP -->|reads/writes repo, opens PR| GitHub["GitHub"]
    AI -->|inference / embeddings| Models["LLM Providers"]
```

### Service responsibilities

| Service | Language / stack | Owns | Does **not** do |
|---|---|---|---|
| **web** | React + Vite + TypeScript | All UI (Levels 7, 12). Talks only to `api-gateway`. | No direct DB or model access. |
| **api-gateway** | Node/TS, Fastify | AuthN/Z, users, orgs, projects, repositories CRUD; the **BFF** that aggregates for the UI; SSE fan-out for streaming. The single public entrypoint. | No LLM calls; no tool execution. |
| **mcp-runtime** | Node/TS (MCP TS SDK) | Tool registry, discovery, permission checks, sandboxed execution, timeouts, retries, per-call tracing (Level 9). | No agent/planning logic; it only *executes* tools. |
| **ai-engine** | Python/FastAPI | Agent orchestration + planning, model gateway (provider abstraction), embeddings, evaluation (Levels 8, 11, 14). | Not internet-facing; reached only via `api-gateway`. Does not execute tools itself — it *requests* them from `mcp-runtime`. |

## 4. The polyglot seam (resolves Level 1 · Q5)

> **Decision:** TypeScript owns the *product surface and tool execution*; Python owns the
> *AI layer*. See [ADR-0001](../adr/ADR-0001-polyglot-backend.md).

- **Boundary is a versioned internal REST contract.** `api-gateway` ↔ `ai-engine` and
  `ai-engine` ↔ `mcp-runtime` speak JSON over HTTP on the internal Compose network. Contracts
  are defined in Level 6 (OpenAPI) and are the *only* coupling between languages.
- **No shared code across the seam.** Shared *shapes* are duplicated as generated types
  (TS types + Pydantic models) from the OpenAPI spec — never a shared runtime library.
- **Why the split, not one language:** Python has the mature AI/agent/eval/embedding
  ecosystem (LangChain-ecosystem, provider SDKs, eval libs); TypeScript gives end-to-end
  type-safety across web ↔ API and has the first-class **MCP TypeScript SDK**. Forcing one
  language sacrifices one of these. The cost — an extra service and a serialization
  boundary — is acceptable at portfolio scale and is a realistic pattern in industry.

## 5. Where data lives (data-ownership map)

Driver **D1** demands one system-of-record. Each store has a single, non-overlapping job.

| Data | Store | Rationale (full ADR) |
|---|---|---|
| Users, orgs, projects, repositories, agents config, conversations, tool-call records, **events/audit log** | **PostgreSQL** | Relational, transactional, the durable truth. [ADR-0002](../adr/ADR-0002-postgresql.md) |
| Sessions, rate-limit counters, cache, streaming token pub/sub, background job queue | **Redis** | Ephemeral, high-churn, low-durability. [ADR-0003](../adr/ADR-0003-redis.md) |
| Code structure: repos→files→functions→APIs→tables→developers + relationships | **Neo4j** | Relationship-first traversal (Level 10). [ADR-0004](../adr/ADR-0004-neo4j.md) |
| Embeddings of code, docs, conversation history (semantic memory) | **pgvector** (in Postgres) | Keeps vectors next to their source-of-truth rows; one fewer service. [ADR-0005](../adr/ADR-0005-pgvector.md) |

> **Rule of thumb (referenced by later Levels):** if losing it on restart is unacceptable →
> Postgres. If it's a fast copy of something rebuildable → Redis. If the *shape of
> relationships* is the query → Neo4j. If it's "find similar" → pgvector.

## 6. Cross-cutting concerns

- **AuthN/Z.** Session-based auth issued by `api-gateway`, sessions in Redis, user records in
  Postgres. Internal services trust the Compose network + a shared internal service token;
  they are never exposed publicly. (Detailed in the Auth milestone + Level 6.)
- **Events & observability.** Every service emits domain events to the append-only event
  store in Postgres and publishes a lightweight copy to Redis pub/sub for live UI streaming
  (Level 13). Traces are reconstructable purely from Postgres.
- **Config & secrets.** Twelve-factor: all config via environment variables, provided by
  Compose `.env`. No secrets in images or git.
- **Model provider abstraction.** `ai-engine` hides providers behind one internal interface,
  so switching OpenAI ↔ Anthropic ↔ local is a config change (detailed in Levels 3, 8).

## 7. Key runtime flow — an agent run (sequence)

```mermaid
sequenceDiagram
    actor U as Developer (web)
    participant A as api-gateway (TS)
    participant E as ai-engine (Py)
    participant M as mcp-runtime (TS)
    participant P as Postgres
    participant N as Neo4j
    participant L as LLM Provider

    U->>A: POST /api/chat (start run)  [SSE opens]
    A->>P: persist conversation + "AgentStarted" event
    A->>E: POST /internal/agents/run
    E->>N: query code graph for context
    E->>P: query semantic memory (pgvector)
    E->>L: send prompt
    L-->>E: plan + tool request
    E->>P: "PromptSent" / "ModelReturned" events
    E->>M: POST /internal/tools/run (fs.read / github.openPR)
    M->>P: permission check + "ToolCalled" event
    M-->>E: tool result
    E->>L: continue with result
    L-->>E: final answer
    E-->>A: stream tokens + result
    A-->>U: SSE tokens → final message
    A->>P: "RunFinished" event (+ optional human-approval gate)
```

This single flow exercises all seven services and every principle: shared data model,
event-per-step, permissioned tool execution, graph + memory context, and a human gate.

## 8. Deployment topology (v1)

Single-node **Docker Compose**: seven containers (`web`, `api-gateway`, `mcp-runtime`,
`ai-engine`, `postgres`, `redis`, `neo4j`) on one network, one `docker compose up`. No
Kubernetes. Scaling path and production hardening are documented in
[Level 15](level-15-deployment.md). Rationale: [ADR-0006](../adr/ADR-0006-docker-compose.md).

## 9. Decision summary

| ADR | Decision | Status |
|---|---|---|
| [0001](../adr/ADR-0001-polyglot-backend.md) | Polyglot backend: TS (product + tools) + Python/FastAPI (AI) | Accepted |
| [0002](../adr/ADR-0002-postgresql.md) | PostgreSQL as primary system-of-record | Accepted |
| [0003](../adr/ADR-0003-redis.md) | Redis for cache / sessions / rate-limit / pub/sub / queue | Accepted |
| [0004](../adr/ADR-0004-neo4j.md) | Neo4j for the code knowledge graph | Accepted |
| [0005](../adr/ADR-0005-pgvector.md) | pgvector (in Postgres) for semantic memory | Accepted |
| [0006](../adr/ADR-0006-docker-compose.md) | Docker + Compose for packaging & single-node deploy | Accepted |

## 10. Open questions (for later Levels)

| # | Question | Resolved in |
|---|---|---|
| A1 | Node framework: Fastify vs NestJS for `api-gateway`? | Level 3 ADR |
| A2 | Job queue: Redis-based (BullMQ) vs a dedicated broker later? | Level 3 / Level 9 |
| A3 | SSE vs WebSocket for streaming to the browser? | Level 7 |
| A4 | Graph sync trigger: on commit vs on demand vs incremental? | Level 10 |

## 11. Changelog

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-07-01 | Initial draft: drivers, C4 context + container views, polyglot seam, data-ownership map, agent-run sequence, deployment topology, ADR summary. |
