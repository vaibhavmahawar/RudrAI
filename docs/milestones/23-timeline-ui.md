# Milestone 23 — Engineering Timeline UI

| | |
|---|---|
| **Milestone** | 23 — Engineering Timeline UI |
| **Status** | Implemented |
| **Estimated effort** | 2–3 days |
| **Depends on** | [14](14-orchestrator-planner.md), [22](22-observability-events.md) |
| **Levels referenced** | [7](../architecture/level-7-conversation.md §9), [11](../architecture/level-11-multi-agent.md) |

> The signature surface: watch a run unfold as an **Engineering Timeline** of role steps, drill into
> any step with a **Node Inspector** (output + tool-call trace), and follow a **Live Console** that
> streams lifecycle and tool events in real time over SSE.

---

## 1. Goal
- Turn the basic run view into a three-part timeline surface: **Timeline** (step nodes) → **Node
  Inspector** (selected step's reasoning, output, and tool calls) → **Live Console** (chronological
  SSE event log).
- Reuse the existing SSE stream (M7) and the read-only steps + tool-call APIs (M9); no backend
  changes.

## 2. Design decisions
- **D1 — No backend changes.** Everything is built from existing endpoints: `/runs/:id`,
  `/runs/:id/steps`, `/runs/:id/stream` (SSE), and `/run-steps/:stepId/tool-calls`. The event
  payloads emitted by runs.service + mcp-runtime are already sufficient.
- **D2 — Console = event log, not token spam.** The Live Console logs lifecycle + tool events
  (`run.started`, `step.started/finished`, `tool.called/result/denied`, `run.finished`, `error`).
  Streamed `token` deltas accumulate into the inspector's live output, not the console, so real
  providers don't flood it. Frame summarizing is defensive about payload shape.
- **D3 — Tool trace on demand + live invalidation.** `useToolCalls(stepId)` fetches only when a step
  is selected. Tool events on the stream invalidate the `["run-steps"]` query prefix so an open
  inspector refreshes as calls land.
- **D4 — Backfill + live are already reconciled.** The SSE endpoint replays durable events from
  Postgres past `Last-Event-ID` before forwarding live frames, so opening a finished run reconstructs
  the console/timeline from the event store (no special-casing in the UI).

## 3. Functional requirements
- FR-1 Timeline lists steps (role badge, title, status, latency); selecting a node opens the
  inspector; the running node is visually marked.
- FR-2 Inspector shows the step's reasoning summary, output text (live tokens while running), the
  tool-call trace (name, status, latency, expandable input/output/error), and raw input/output JSON.
- FR-3 Live Console appends a severity-coded line per lifecycle/tool event, newest at the bottom,
  auto-scrolling, with a live indicator while connected.
- FR-4 Cancel remains available for PENDING/RUNNING runs; errors surface inline.

## 4. Non-functional requirements
- Web typecheck + lint + production build clean. No new dependencies. Graceful when SSE is briefly
  unavailable (EventSource auto-reconnect; caches backfill on reconnect).

## 5. Files to create / change
**web:** `src/pages/project/RunTimelinePage.tsx` (redesign: `NodeInspector`, `ToolCallRow`,
`LiveConsole`); `src/api/runs.ts` (`useToolCalls`, `ConsoleLine`, richer `useRunStream` log + tool
listeners); `src/api/types.ts` (`ToolCall`, `ToolCallStatus`); `src/styles.css` (layout, inspector,
tool-call, console, `status-warn`). **docs:** this file + roadmap.

## 6. Database changes
None.

## 7. Backend
None. Consumes existing read-only routes and the SSE stream.

## 8. Frontend
`RunTimelinePage` renders a header, a two-column Timeline/Inspector grid (stacks under 900px), and a
full-width Live Console. `useRunStream` now returns `{ connected, liveTokens, log, lastError }`.

## 9. AI
None.

## 10. Acceptance criteria
- [x] Selecting a timeline node shows its output + tool-call trace in the inspector.
- [x] The Live Console streams lifecycle + tool events with severity dots and auto-scroll.
- [x] Opening a completed run reconstructs the timeline/console from the event store (backfill).
- [x] Cancel works for in-flight runs.

## 11. Manual testing
```bash
# Start a run, then open /projects/<pid>/runs/<runId>
# Watch the Live Console stream step + tool events; click a node to inspect its tool calls.
```

## 12. Definition of Done
- [x] Web typecheck + lint + `vite build` green. No backend/schema changes.
- [x] Roadmap updated.

## 13. Rollback
Restore the previous single-column `RunTimelinePage` and drop the console/tool-call additions in
`runs.ts`/`types.ts`/`styles.css`.
