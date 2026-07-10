# Milestone 9 — MCP Runtime

| | |
|---|---|
| **Milestone** | 9 — MCP Runtime |
| **Status** | Implemented |
| **Estimated effort** | 3–4 days |
| **Depends on** | [Milestone 5](05-ai-gateway.md), [Milestone 7](07-conversation-engine.md) |
| **Levels referenced** | [2](../architecture/level-2-architecture.md), [3](../architecture/level-3-tech-stack.md), [5](../db/level-5-database-design.md), [6](../api/level-6-api-contracts.md), [9](../architecture/level-9-mcp-runtime.md), [13](../architecture/level-13-observability.md) |

> **The safety boundary.** `mcp-runtime` becomes the one place tools execute (Level 9, P4). This
> milestone builds the generic runtime — **registry → discovery → auth → permissions → execution
> → timeouts → retries → tracing** — with built-in **mock tools** so the whole pipeline is testable.
> Every call writes a durable `tool_calls` row and emits `ToolCalled`/`ToolResult`/`PermissionDenied`
> events. Real `fs.*` (M10) and `github.*` (M11) tools plug into this frame unchanged.

---

## 1. Goal
- `POST /internal/tools/run` runs the 8-stage pipeline (Level 9 §2) and returns
  `{ status, output, latencyMs }` or a typed tool error.
- `GET /internal/tools` lists tool descriptors (discovery for the model, Level 8 §6).
- Durable `tool_calls` persistence + `ToolCalled`/`ToolResult`/`PermissionDenied` events
  (emit-then-publish to `stream:run:{runId}`).
- api-gateway: read-only `GET /run-steps/:stepId/tool-calls` and SSE `tool.*` frames.

## 2. Design decisions
- **D1 — Runtime in `apps/mcp-runtime`.** Not api-gateway (Level 2, ADR-0001). It gains a Prisma
  client + ioredis so it owns `tool_calls` writes and event emission (Level 13: "emitted by
  mcp-runtime"). api-gateway only exposes read APIs; ai-engine is the executor *client*.
- **D2 — Custom in-process registry over the REST seam.** Level 6 fixes the contract
  (`/internal/tools`, `/internal/tools/run`); the tool descriptor uses **zod** schemas. The
  official `@modelcontextprotocol/sdk` is an implementation detail we can adopt later without
  changing the seam, so it is deferred (keeps M9 offline + dependency-light).
- **D3 — Built-in mock tools only.** `mock.echo` (idempotent), `mock.sleep` (drives TIMEOUT),
  `mock.boom` (drives FAILED). Real `fs.*`/`github.*` are M10/M11. The mock tools also satisfy the
  Level 14 requirement (happy path + PermissionDenied + TIMEOUT tests).
- **D4 — Permission intersection, deny-by-default.** Each descriptor declares
  `requiredPermissions`; the caller passes `permissions` on the run request; every required scope
  must be present else `DENIED`. `permissionGranted` is persisted. Role-allowlist *filtering* of
  discovery waits for `Agent.config` (M14) — M9 returns all descriptors.
- **D5 — Synchronous execution + bounded retry for idempotent tools.** Timeouts via a race; retry
  (with backoff) only when `idempotent && maxRetries > 0`. BullMQ queued execution is deferred
  until a genuinely long-running tool exists (no dead queue now; Level 9 §5 / A2 unchanged).
- **D6 — ai-engine is the canonical caller.** An `McpClient` seam + `MCP_RUNTIME_URL` are added
  now; the run orchestrator that actually drives tools lands in M14 (roles). Wiring it here keeps
  the seam tested.

## 3. Functional requirements
- FR-1 All `/internal/*` on mcp-runtime require `X-Internal-Token` (401 otherwise).
- FR-2 `GET /internal/tools` → `{ tools: [{ name, title, description, inputSchema (JSON Schema),
  idempotent, requiredPermissions, timeoutMs, dangerLevel }] }`.
- FR-3 `POST /internal/tools/run { runStepId, toolName, input, permissions }`:
  1. resolve `runStepId` → run/project (unknown → `FAILED`, `not_found`);
  2. unknown tool → `FAILED` (`unknown_tool`);
  3. input fails the tool's zod schema → `FAILED` (`validation`);
  4. `requiredPermissions ⊄ permissions` → `DENIED` + `PermissionDenied` event;
  5. execute with `timeoutMs`; exceeding → `TIMEOUT`;
  6. failed + idempotent + retries left → retry; else finish;
  7. write `tool_calls` row + emit `ToolCalled` then `ToolResult`;
  8. return `{ status, output, latencyMs }`.
- FR-4 api-gateway `GET /run-steps/:stepId/tool-calls` → member-scoped list of the step's calls.
- FR-5 SSE: `ToolCalled → tool.called`, `ToolResult → tool.result`, `PermissionDenied → tool.denied`.

## 4. Non-functional requirements
- **Deny by default / least privilege** (Level 9 §1). Secrets never persisted; large payloads
  truncated (mock tools don't hit this, but the trace path truncates output > 8 KB).
- **Durability first:** `tool_calls` row + `events` row are the truth; a failed Redis publish is
  logged, never thrown (reuses M7 emit-then-publish).
- **Offline:** mock tools + faked clients keep unit tests network-free.
- **Isolation:** ai-engine/gateway never execute tools; only mcp-runtime does.

## 5. Files to create / change
**db:** `schema.prisma` (`ToolCallStatus`, `ToolCall`, `RunStep.toolCalls`); migration `…_tool_calls`.
**mcp-runtime:** `package.json` (+`@rudra/db`, `@rudra/events`, `ioredis`); `src/app.ts` (wire);
`src/lib/auth.ts`, `src/lib/tracing.ts`, `src/registry/{types,index}.ts`,
`src/tools/mock.ts`, `src/execution/executor.ts`, `src/modules/tools/{schema,routes,controller}.ts`,
`src/repository/tool-calls.repository.ts`; unit tests.
**api-gateway:** `lib/events.ts` (tool SSE map); `modules/tool-calls/*` (5 files); `app.ts` (wire).
**ai-engine:** `app/tools/mcp_client.py`; `app/core/config.py` (`MCP_RUNTIME_URL`); test.
**contracts:** `openapi.internal.yaml` (`/tools`, `/tools/run`); `openapi.public.yaml`
(`/run-steps/{stepId}/tool-calls`).
**env:** `.env`, `.env.example` (`MCP_RUNTIME_URL`).

## 6. Database changes
```prisma
enum ToolCallStatus { PENDING RUNNING SUCCEEDED FAILED TIMEOUT DENIED }

model ToolCall {
  id                String         @id @default(cuid())
  runStepId         String
  toolName          String
  input             Json
  output            Json?
  status            ToolCallStatus @default(PENDING)
  permissionGranted Boolean        @default(false)
  latencyMs         Int?
  error             String?
  startedAt         DateTime?
  finishedAt        DateTime?
  runStep           RunStep        @relation(fields: [runStepId], references: [id])
  createdAt         DateTime       @default(now())
  @@index([runStepId])
  @@index([toolName])
}
```
`RunStep` gains `toolCalls ToolCall[]`.

## 7. Backend
`executor.run()` implements the 8 stages; `ToolRegistry` holds descriptors keyed by name;
`ToolEvents` (mcp-runtime copy of the M7 emitter) writes the `events` row then publishes to
`stream:run:{runId}`; `ToolCallsRepository` creates/updates the row and resolves
`runStep → { runId, projectId }`. The gateway `tool-calls` module lists a step's calls after
asserting org membership (`runStep → run → project → org`).

## 8. Frontend
None. The Tools view lives inside the Run Timeline **Node Inspector** (M23) and the Activity
stream (M22); Roles' tool allowlist is M14. M9 is backend + tests (Level 9 §8, Level 14).

## 9. AI
ai-engine gains `app/tools/mcp_client.py` (`discover()`, `run_tool()`) + `MCP_RUNTIME_URL`. It is
the seam the multi-role orchestrator (M14) uses; no run drives tools yet in M9.

## 10. Acceptance criteria
- [ ] `/internal/tools*` require the internal token (401 without).
- [ ] `GET /internal/tools` lists the mock tools with JSON-Schema input.
- [ ] `mock.echo` with the right permission → `SUCCEEDED`, echoes input, `tool_calls` row written,
      `ToolCalled`+`ToolResult` events emitted.
- [ ] Missing scope → `DENIED`, `permissionGranted=false`, `PermissionDenied` event.
- [ ] `mock.sleep` beyond `timeoutMs` → `TIMEOUT`.
- [ ] `mock.boom` (idempotent, maxRetries=2) retries then finishes `FAILED`.
- [ ] Bad input → `FAILED` (validation); unknown tool → `FAILED` (unknown_tool).
- [ ] gateway `GET /run-steps/:stepId/tool-calls`: member 200, other org 403, anon 401.

## 11. Manual testing
```bash
TOKEN=$(grep INTERNAL_TOKEN .env | cut -d= -f2)
curl -s localhost:4100/internal/tools -H "x-internal-token: $TOKEN" | jq
curl -sX POST localhost:4100/internal/tools/run -H "x-internal-token: $TOKEN" \
  -H 'content-type: application/json' \
  -d '{"runStepId":"<step>","toolName":"mock.echo","input":{"text":"hi"},"permissions":["mock:echo"]}'
```

## 12. Definition of Done
- [ ] Acceptance criteria met; mcp-runtime + gateway unit tests green; ai-engine pytest green.
- [ ] typecheck + lint clean (all TS apps); ruff/mypy clean (ai-engine); migration applies.
- [ ] OpenAPI (internal + public) updated.

## 13. Rollback
Drop `ToolCall` + `ToolCallStatus` (leaves `RunStep` intact). Revert mcp-runtime to the health-only
app, remove the gateway `tool-calls` module + SSE map additions, and the ai-engine client. No other
table references `tool_calls`.
