# Level 9 — MCP Runtime

| | |
|---|---|
| **Product** | Rudra AI — *Autonomous Engineering Platform* |
| **Document** | Level 9 — MCP Runtime |
| **Status** | Draft |
| **Version** | 0.1 |
| **Last updated** | 2026-07-01 |
| **Depends on** | [Level 2](level-2-architecture.md), [Level 4](level-4-folder-structure.md), [Level 6](../api/level-6-api-contracts.md), [Level 8](level-8-ai.md) |
| **Consumed by** | [Level 11 (Roles)](level-11-multi-agent.md), [Level 13 (Observability)](level-13-observability.md), Filesystem/GitHub tool milestones |

> **Purpose.** The `mcp-runtime` (TS, MCP SDK) is the **only** place tools execute. It is the
> safety boundary of the platform (principle P4). This Level specifies the full pipeline:
> registry → discovery → auth → permissions → execution → timeouts → retries → tracing →
> logging → error handling. Resolves **A2** (queue/broker).

---

## 1. Position & principles

`ai-engine` never touches the filesystem, Git, or a shell directly — it **requests** tool
execution from `mcp-runtime`. This isolation means every consequential action is
permission-checked, time-bounded, retried under policy, and traced in one place.

Principles: **least privilege** (a role gets only the tools it needs), **deny by default**
(unknown tool or missing permission → rejected), **everything traced** (P2), **idempotency
awareness** (retries only where safe).

## 2. Execution pipeline

```mermaid
flowchart TD
    Req["POST /internal/tools/run\n{ runStepId, toolName, input, permissions }"] --> Auth["1. Internal auth\n(X-Internal-Token)"]
    Auth --> Reg["2. Registry lookup\n(tool exists? get schema)"]
    Reg --> Val["3. Validate input\nagainst tool schema"]
    Val --> Perm["4. Permission check\n(role allowlist + scopes)"]
    Perm --> Exec["5. Execute in sandbox\nwith timeout"]
    Exec --> Retry{"6. Failed & idempotent\n& retries left?"}
    Retry -->|yes| Exec
    Retry -->|no| Trace["7. Trace + emit events\n(ToolCalled, ToolResult)"]
    Trace --> Resp["8. Return { status, output, latencyMs }\nor typed error"]
```

Each numbered stage is a discrete module under `apps/mcp-runtime/src/` (Level 4 §5).

## 3. Tool Registry & discovery

- **Registry** (`registry/`): every tool self-registers with a descriptor:
  ```text
  { name: "fs.write", title, description,
    inputSchema (zod/JSON Schema), outputSchema,
    idempotent: false, requiredPermissions: ["fs:write"],
    timeoutMs: 5000, maxRetries: 0, dangerLevel: "high" }
  ```
- **Discovery** (`GET /internal/tools`): returns the descriptors (minus internals) so
  `ai-engine` can present tool definitions to the model (Level 8 §6). The list returned to a
  given role is **filtered to that role's allowlist**.
- **v1 tools:** `fs.read`, `fs.write`, `fs.list`, `fs.search` (Filesystem milestone);
  `github.readRepo`, `github.openPR`, `github.comment` (GitHub milestone); `shell.run`
  (guarded, high danger). New tools = a new folder + a registry entry (Level 4 §5).

## 4. Authentication & permissions

- **Service auth:** all `/internal/*` calls require `X-Internal-Token`; the runtime is not
  internet-facing (Level 2). Missing/invalid → `401`.
- **Permission model:** each tool declares `requiredPermissions` (scopes like `fs:write`,
  `github:pr`). The caller passes the role's granted permissions (derived from Level 5
  `agents.config` allowlist). The check is **intersection**: every required scope must be
  present, else `DENIED` (`403`-equivalent tool error) — and the denial is itself an event.
- **Resource scoping:** filesystem tools are jailed to the project's workspace path; GitHub
  tools are scoped to the project's connected repo + the stored integration token (Level 5
  `integrations`, decrypted at use).

## 5. Execution, timeouts, retries

- **Sandboxing:** filesystem tools operate only within the project workspace root
  (path-traversal rejected). `shell.run` executes in a constrained environment with an
  allowlist/denylist and a hard timeout; it is `dangerLevel: high` and gated by human approval
  in default role flows.
- **Timeouts:** per-tool `timeoutMs`; exceeding → the call is aborted and returns `TIMEOUT`.
- **Retries:** only for `idempotent: true` tools (e.g. `fs.read`, `github.readRepo`), bounded
  by `maxRetries` with backoff. Non-idempotent tools (`fs.write`, `github.openPR`) are
  **never auto-retried** — failure is surfaced so the role decides.
- **Concurrency:** long-running/queued tool work uses the **Redis/BullMQ** queue (A2
  resolved: **stay on BullMQ for v1**; dedicated broker is an ADR-0003 exit condition).

## 6. Tracing & logging

- Every call writes a `tool_calls` row (Level 5) and emits `ToolCalled` (start) + `ToolResult`
  (`SUCCEEDED|FAILED|TIMEOUT|DENIED`) events (Level 13) with `runStepId` correlation.
- **Input/output capture** is stored on the `tool_calls` row (jsonb); large payloads are
  truncated with a pointer, secrets are redacted before persistence.
- Structured logs carry `requestId` + `runStepId` + `toolName` for cross-service tracing.

## 7. Error handling (typed)

| Tool error | `status` | Surfaced to public as |
|---|---|---|
| Input failed schema | `FAILED` (validation) | `422`-style tool error to ai-engine → step self-corrects (Level 8 §6) |
| Permission denied | `DENIED` | logged event; step fails with a clear reason |
| Timeout | `TIMEOUT` | `504 UPSTREAM_TIMEOUT` if it bubbles to the public API |
| Tool threw / upstream (GitHub 5xx) | `FAILED` | `502 UPSTREAM_ERROR`; internal detail kept in events only |

Errors never leak stack traces or secrets to the public API (Level 6 §2).

## 8. Adding a tool (checklist — referenced by tool milestones)

1. Create `apps/mcp-runtime/src/tools/<tool>/` with the implementation + schemas.
2. Set descriptor fields (idempotent, requiredPermissions, timeout, maxRetries, dangerLevel).
3. Register in `registry/`.
4. Add contract to `packages/api-contracts` if the internal shape changes.
5. Add unit + integration tests (Level 14), including a **permission-denied** and a
   **timeout** test.

## 9. Open questions

| # | Question | Resolved in |
|---|---|---|
| MCP1 | Container-level sandbox (gVisor/nsjail) for `shell.run` beyond process limits? | security milestone |
| MCP2 | Support external/third-party MCP servers (marketplace) — v1 or later? | later (non-goal for v1) |

## 10. Changelog

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-07-01 | Initial draft: 8-stage execution pipeline, tool registry + descriptors, discovery, internal auth + permission intersection model, sandboxing/timeouts/retries (idempotency-aware), tracing/logging, typed error mapping, add-a-tool checklist. Resolves A2. |
