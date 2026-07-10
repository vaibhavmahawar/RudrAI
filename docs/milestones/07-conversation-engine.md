# Milestone 7 — Conversation Engine

| | |
|---|---|
| **Milestone** | 7 — Conversation Engine |
| **Status** | Implemented |
| **Estimated effort** | 3–4 days |
| **Depends on** | [Milestone 5](05-ai-gateway.md), [Milestone 6](06-prompt-registry.md) |
| **Levels referenced** | [2](../architecture/level-2-architecture.md), [5](../db/level-5-database-design.md), [6](../api/level-6-api-contracts.md), [8](../architecture/level-8-ai.md), [11](../architecture/level-11-multi-agent.md), [13](../architecture/level-13-observability.md) |

> The first **run**: turn a requirement into a durable, inspectable **Engineering Timeline** and
> stream it live. This milestone adds conversations/messages, the `runs`/`run_steps`/`events`
> tables, an append-only **event store** with **emit-then-publish** to Redis, and an **SSE**
> endpoint that backfills from Postgres then streams live. The run executor is a *skeleton* — one
> step, one Mock model turn — but the whole event → stream → timeline machinery is real.

---

## 1. Goal
- Create conversations + append messages (append-only).
- `POST /projects/:projectId/runs` starts a run (`202` + `streamUrl`) and executes it asynchronously.
- Durable **event store** (`events`) written first, then published to Redis `stream:run:{runId}`.
- `GET /runs/:runId/stream` (SSE): replays persisted events on connect, then streams live frames.
- A **Runs** UI tab: start a run, watch the timeline update live, inspect a step.

## 2. Design decision — where the orchestrator lives (M7)
Level 6 §6.1 sketches `POST /internal/agents/run` executing in ai-engine. But ai-engine is
currently **stateless** (no DB client), and the M7 skeleton is a single Mock turn. Adding a Python
Postgres layer now would be premature.

**Decision:** the M7 run executor runs in **api-gateway** (which already owns Prisma + Redis) and
calls ai-engine's existing `POST /internal/models/complete` for the model turn. When real
multi-role orchestration lands (tool calls, graph/memory context — all Python), the orchestrator
moves into ai-engine per Level 11. The public API, `runs`/`run_steps`/`events` schema, event names,
and SSE contract are all built to that final shape, so only the *executor's location* changes later.

Also: the Level 6 `NO_PLANNER` gate is deferred (no agents until M14); any member may start a run.

## 3. Functional requirements
- FR-1 `POST /projects/:projectId/conversations` `{title?}`; `GET …/conversations`; `GET /conversations/:id/messages`.
- FR-2 `POST /projects/:projectId/runs` `{requirement, conversationId?}` → `202 { run, streamUrl }`.
- FR-3 Executor (async): `PENDING → RUNNING`; create one `RunStep` (PLANNER, seq 1); optional
  `USER` message; call Mock complete; persist step `SUCCEEDED` + output; optional `ASSISTANT`
  message; `RunFinished`/`COMPLETED`. On model failure → step `FAILED`, run `FAILED`.
- FR-4 Each state change **emits an event**: `events` row first (durable), then Redis publish.
  Names → SSE: `RunStarted`→`run.started`, `AgentStarted`→`step.started`, live `token`,
  `AgentFinished`→`step.finished`, `RunFinished`→`run.finished`, `RunFailed`→`error`.
- FR-5 `GET /runs/:runId` summary; `GET /runs/:runId/steps`; `GET /runs/:runId/steps/:stepId`;
  `POST /runs/:runId/cancel` (PENDING/RUNNING → CANCELLED).
- FR-6 `GET /runs/:runId/stream` (SSE): on connect replay persisted events (ordered by id) then
  stream live from Redis; frames carry `id:` for `Last-Event-ID`.
- FR-7 Web **Runs** tab: list runs, start a run, open a run → live timeline + step inspector.

## 4. Non-functional requirements
- **Durability first:** timeline fully reconstructs from Postgres if Redis is down (Level 13 §1).
- **Tenancy:** every route resolves the run/conversation → project → org and enforces membership.
- **Append-only:** `messages`, `events` never mutated; `runs`/`run_steps` mutate status only.
- **SSE hygiene:** dedicated (duplicated) Redis connection per subscriber; unsubscribe + close on
  client disconnect or terminal run; no secrets in event payloads.
- **Offline:** end-to-end works with the Mock provider; tests never hit the network.

## 5. Files to create / change
**db:** `schema.prisma` (+enums `RunStatus`,`StepStatus`,`MessageRole`,`ActorType`; models
`Conversation`,`Message`,`Run`,`RunStep`,`Event`; relations on `User`/`Project`/`Organization`);
migration `…_conversations_runs`.
**api-gateway:** `lib/events.ts` (emitter + SSE mapping), `lib/sse.ts` (frame writer),
`modules/conversations/*`, `modules/runs/*` (incl. async executor + SSE handler); register in
`app.ts`; extend `lib/ai-engine.client.ts` with `complete()`.
**contracts:** `openapi.public.yaml` (conversations, runs, stream).
**web:** `api/conversations.ts`, `api/runs.ts` (+ `useRunStream`), `pages/project/RunsListPage.tsx`,
`RunTimelinePage.tsx`; wire routes in `App.tsx`, tab already exists.
**tests:** `runs.service.test.ts` (executor lifecycle + events), `conversations.service.test.ts`,
`runs.integration.test.ts` (start → poll → steps/events), `ai-engine.client` complete test.

## 6. Database changes
Add enums + `Conversation`, `Message`, `Run`, `RunStep`, `Event` exactly per Level 5 §8 (subset of
relations that exist now: `Agent`/`Approval`/`Evaluation`/`ToolCall` FKs are added in their own
milestones). `Event.id` is `BigInt` autoincrement → the SSE `Last-Event-ID`.

## 7. Backend
`EventsEmitter.emit()` inserts the `events` row then publishes `{id, event, data}` to
`stream:run:{runId}`; `publishLive()` publishes ephemeral `token` frames (not persisted). The runs
service starts the run, returns `202`, and kicks off `executeRun(runId)` as a floating task
(single-node; a durable queue arrives later). The SSE controller subscribes on a duplicated Redis
client, replays Postgres events, then flushes buffered live frames (id-deduped).

## 8. Frontend
Runs tab → `RunsListPage` (start-run form + list). `runs/:runId` → `RunTimelinePage` using
`useRunStream(runId)` (native `EventSource`, cookie auth). Live tokens render into the active step;
on reconnect the hook refetches `/steps` to backfill. A step row expands to the inspector payload.

## 9. AI
No new ai-engine endpoint — the executor reuses `POST /internal/models/complete` (Mock). Provider
token streaming is deferred; M7 emits a single `token` frame with the full content.

## 10. Acceptance criteria
- [ ] Start a run → `202` with `streamUrl`; polling `GET /runs/:id` reaches `COMPLETED`.
- [ ] `GET /runs/:id/steps` shows one `SUCCEEDED` PLANNER step with the Mock output.
- [ ] `events` contains `RunStarted, AgentStarted, AgentFinished, RunFinished` for the run.
- [ ] SSE connect after completion still replays the full timeline (Postgres backfill).
- [ ] With `conversationId`, a `USER` + `ASSISTANT` message pair is appended.
- [ ] Cross-tenant access to a run/conversation → `403`; unauthenticated → `401`.

## 11. Definition of Done
- [ ] Acceptance criteria met; gateway unit + integration green (offline, fake ai-engine).
- [ ] typecheck + lint clean; migration applies; OpenAPI updated.

## 12. Rollback
Drop the five tables + four enums (down migration); remove the two modules, `lib/events.ts`,
`lib/sse.ts`, the client `complete()`, and the Runs UI. No earlier table references these.
