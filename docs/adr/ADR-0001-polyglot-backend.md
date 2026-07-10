# ADR-0001 — Polyglot backend: TypeScript + Python/FastAPI

- **Status:** Accepted
- **Date:** 2026-07-01
- **Deciders:** Core team
- **Related:** Level 2 driver D6; Level 1 principle P7; resolves Level 1 open question Q5

## Context

RudraAI has two very different workloads:

1. A **product surface** — web UI, auth, CRUD for users/projects/repos, a BFF, streaming, and
   a **tool-execution runtime**. This benefits from end-to-end type safety and has, in MCP,
   a first-class **TypeScript SDK**.
2. An **AI layer** — agent orchestration, model/provider calls, embeddings, and evaluation.
   The mature, actively-maintained ecosystem for this work is overwhelmingly **Python**.

We must choose a language strategy before defining services (Level 2) and folders (Level 4).

## Decision

Adopt a **polyglot backend with a single, versioned REST seam**:

- **TypeScript (Node, Fastify)** for `web`, `api-gateway`, and `mcp-runtime`.
- **Python (FastAPI)** for `ai-engine` (agents, model gateway, embeddings, evals).
- The languages communicate **only** over internal REST contracts defined in Level 6. Shared
  data shapes are **generated** from the OpenAPI spec into TS types and Pydantic models — no
  shared runtime library crosses the seam.

## Alternatives considered

| Option | Why rejected |
|--------|--------------|
| **Node/TypeScript only** | Would force the AI layer onto less mature JS agent/eval/embedding tooling and away from provider SDKs; higher risk on the most novel part of the system. |
| **Python only (FastAPI + e.g. Reflex/Django)** | Loses end-to-end TS type-safety for the web/API surface and, more importantly, the first-class **MCP TypeScript SDK**; Python front-of-house ergonomics are weaker for a rich SPA. |
| **Polyglot but coupled via a shared gRPC/proto + shared lib** | More upfront ceremony than a portfolio-scale project needs; REST+OpenAPI gives readable contracts and easy debugging. gRPC is noted as a future optimization. |
| **Monorepo single-process ("modular monolith") in one language** | Same language-tradeoff problem as the single-language options; also weakens the safety boundary (D4) around tool execution. |

## Consequences

**Positive**

- Each layer uses its strongest ecosystem; the risky AI work sits in Python.
- The TS↔Py boundary is explicit, documented (Level 6), and testable in isolation.
- The `mcp-runtime` service boundary reinforces the "safe by construction" principle (D4).

**Negative / costs**

- One extra service and a serialization boundary; two toolchains to run in CI and Compose.
- Duplicated data shapes must be **generated** to avoid drift (build-step obligation).
- Cross-service calls add latency vs an in-process call (mitigated: internal network, and
  streaming is handled via SSE + Redis pub/sub).

**Follow-on obligations**

- Level 6 must define every internal contract as OpenAPI.
- CI must fail on generated-type drift.

## When this stops being enough

- If cross-service latency on the hot agent path becomes the bottleneck → introduce gRPC or
  co-locate hot paths.
- If the team is small and the extra service is pure overhead → consider merging
  `mcp-runtime` into `api-gateway` (still TS) while keeping Python for AI.
- If a single language gains a genuinely first-class MCP **and** AI ecosystem → revisit the
  split entirely.
