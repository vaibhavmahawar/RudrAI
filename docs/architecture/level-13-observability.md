# Level 13 — Observability

| | |
|---|---|
| **Product** | Rudra AI — *Autonomous Engineering Platform* |
| **Document** | Level 13 — Observability |
| **Status** | Draft |
| **Version** | 0.1 |
| **Last updated** | 2026-07-01 |
| **Depends on** | [Level 5](../db/level-5-database-design.md), [Level 6](../api/level-6-api-contracts.md), [Level 9](level-9-mcp-runtime.md), [Level 11](level-11-multi-agent.md) |
| **Consumed by** | [Level 12 (UI)](../frontend/level-12-ui.md) Timeline/Activity; [Level 14](level-14-testing.md) |

> **Purpose.** Principle P2: *everything that happens is a traceable, replayable event.* This
> Level defines the canonical event catalog, the emission contract, how events power the
> Engineering Timeline, and metrics/logs/health. The Engineering Timeline (Level 1 §6.2) is
> nothing more than a **projection of these events** — so this Level is what makes the
> signature feature honest.

---

## 1. The event model

- **Store:** append-only `events` table (Level 5 §6.17) — the durable truth. **Live channel:**
  Redis pub/sub `stream:run:{runId}` (best-effort) for SSE (Level 6 §5).
- **Emit-then-publish:** every producer **first writes** the `events` row (durable), **then
  publishes** to Redis. If Redis is down, the timeline still fully reconstructs from Postgres.
- **Correlation:** every event carries `runId`/`runStepId` (when applicable), `projectId`,
  `actorType`+`actorId`, and inherits the `X-Request-Id` of the triggering call.
- **Idempotency:** events are keyed so retries (Level 8 §7) don't double-count (e.g.
  `runStepId` + attempt).

## 2. Canonical event catalog

| Event `type` | Emitted by | Payload highlights | Timeline meaning |
|---|---|---|---|
| `RunStarted` | api-gateway | requirement, roleFlow | timeline begins |
| `AgentStarted` | ai-engine | roleType, stepId, sequence | node starts |
| `PromptSent` | ai-engine | promptKey@version, tokenCountIn, model | (inspector: prompt) |
| `ModelReturned` | ai-engine | tokensOut, cost, latencyMs | (inspector: metrics) |
| `ToolCalled` | mcp-runtime | toolName, input(redacted) | (inspector: tools) |
| `ToolResult` | mcp-runtime | status, latencyMs, output(truncated) | tool done |
| `PermissionDenied` | mcp-runtime | toolName, missingScopes | safety event |
| `StepEvaluated` | ai-engine | suiteId, score, passed | (inspector: eval) |
| `AgentFinished` | ai-engine | stepId, status, cost, latencyMs | node completes |
| `ApprovalRequired` | ai-engine | approvalId | run pauses |
| `HumanApproved` / `HumanRejected` | api-gateway | decidedBy, comment | gate decision |
| `GraphUpdated` | ai-engine (job) | repoId, nodesChanged | graph synced |
| `RunFinished` | ai-engine/api-gateway | status, totalCost | terminal |
| `RunFailed` | ai-engine | stepId, reason | terminal (error) |

Event `type` values are a **closed enum** in `packages/events` (+ generated Python twin) so
producers and the UI agree (Level 4 §7).

## 3. How the Engineering Timeline is built

```mermaid
flowchart LR
    Prod["Producers\n(gateway / ai-engine / mcp)"] -->|1. write| PG[("events (Postgres)")]
    Prod -->|2. publish| RD[("Redis pub/sub")]
    RD -->|SSE| UI["Timeline (live)"]
    PG -->|GET /runs/:id/steps + /events| UI2["Timeline (replay/backfill)"]
```

- **Live:** SSE consumes Redis events → updates React Query cache (Level 7 §9).
- **Replay:** any run's timeline reconstructs by reading `run_steps` + `events` ordered by
  `[runId, createdAt]` — this is what makes runs auditable forever, and reconnection
  backfill reliable.
- **Node inspector** fields map 1:1 to events: prompt←`PromptSent`, tools←`ToolCalled`/
  `ToolResult`, metrics←`ModelReturned`/`AgentFinished`, eval←`StepEvaluated`.

## 4. Audit log (security subset)

`audit_logs` (Level 5 §6.18) captures sensitive actions separately: login/logout,
membership/permission change, integration token set/remove, approval decisions. Distinct from
`events` for retention + access-control reasons (Level 5 rationale). Emitted by api-gateway and
mcp-runtime on the relevant actions.

## 5. Metrics

Derived from events (no separate metrics pipeline required at v1):
- **Per run:** total cost, wall-clock duration, steps, retries, tools used.
- **Per role (KPIs, Level 11):** eval pass rate, tests-pass rate, rework rate, avg cost/latency.
- **Per project:** runs over time, approval rate (North Star: *trustworthy autonomy*,
  Level 1 §9), cost trend.
- Exposed via `GET /projects/:id/events` aggregations and role KPI endpoints; surfaced on the
  Dashboard (Level 12 §2).

> **Future (Level 15 scale):** optional OpenTelemetry export + Prometheus/Grafana; not needed
> for single-node v1, where Postgres aggregation suffices.

## 6. Logging

- **Structured JSON logs** in every service with `requestId`, `runId`, `runStepId`,
  `toolName`, `service`, `level`. Logs are for engineers; **events** are for the product.
- **Redaction:** secrets/tokens/PII redacted before logging or event persistence (shared
  redaction util in `packages/shared`).
- Log levels configurable via env; default `info`, `debug` in dev.

## 7. Health & readiness

- Each service exposes `/health` (liveness) and `/ready` (dependencies: DB/Redis/Neo4j
  reachable). Compose healthchecks (Level 15) gate startup ordering.

## 8. Open questions

| # | Question | Resolved in |
|---|---|---|
| OB1 | Event retention/downsampling policy + archival target (DB2)? | Level 15 |
| OB2 | Add OpenTelemetry tracing spans in v1, or defer? | Level 15 |

## 9. Changelog

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-07-01 | Initial draft: emit-then-publish event model, canonical closed-enum event catalog, timeline projection (live + replay), audit-log subset, event-derived metrics/KPIs, structured logging + redaction, health/readiness. |
