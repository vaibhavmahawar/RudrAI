# Milestone 16 — Backend Engineer Role

| | |
|---|---|
| **Milestone** | 16 — Backend Engineer Role |
| **Status** | Implemented |
| **Estimated effort** | 4–5 days |
| **Depends on** | [14](14-orchestrator-planner.md), [10](10-filesystem-tool.md), [15](15-architect-role.md) |
| **Levels referenced** | [11](../architecture/level-11-multi-agent.md), [8](../architecture/level-8-ai.md §6), [9](../architecture/level-9-mcp.md) |

> **The first tool-using role.** Introduces the **MCP tool-calling loop** (Level 8 §6): the Backend
> role explores and writes code through the `fs.*` tools (M10) in a bounded agentic loop, grounded in
> the Architect's design (M15) and graph context (M13).

---

## 1. Goal
- A reusable **tool-calling loop** in `ai-engine`: prompt the model → parse a tool directive →
  execute it via the `McpClient` (M9) against mcp-runtime → feed the observation back → iterate,
  bounded by `max_iters`, until the model returns a final answer.
- A real **Backend** role that uses the loop with the `fs` tool allowlist (`fs.read`, `fs.list`,
  `fs.search`, `fs.write`) to implement the requirement, returning the files it wrote + a trace.
- The gateway passes the **persisted `runStepId`** into the step so mcp-runtime can resolve the
  project sandbox (`WORKSPACE_ROOT/{projectId}`) and record `ToolCall` rows against the step.

## 2. Design decisions
- **D1 — Text-directive tool protocol (not native function-calling).** `ModelProvider.complete()`
  is text-only today. The loop prompts the model to emit a JSON tool directive
  (`{"tool": …, "input": …}`) or a final answer, and parses it best-effort — the same pattern as
  Planner/Architect. This keeps every provider (incl. the offline mock) usable through one loop;
  native tool-calling can later slot behind the same seam without touching roles.
- **D2 — `runStepId` is the tool-execution key.** mcp-runtime derives `projectId` (and writes
  `ToolCall` rows) from the persisted `RunStep`. The gateway creates the step **before** calling
  ai-engine, then passes its id; the loop only invokes tools when it has both an `McpClient` and a
  `runStepId`. Offline/mock runs therefore make **zero** tool calls and stay deterministic.
- **D3 — Role-scoped allowlist + permissions.** The Backend role fixes its tool allowlist and
  grants `["fs:read", "fs:write"]`; the loop refuses out-of-allowlist tools and mcp-runtime enforces
  `requiredPermissions` (Level 9). Danger (`fs.write` is high) is bounded by the sandbox jail (M10).
- **D4 — Bounded + degrading.** The loop caps iterations; an unreachable tool runtime ends the loop
  with the model's current answer rather than failing the step (the gateway's retry/failure handling
  is unchanged).

## 3. Functional requirements
- FR-1 `run_tool_loop(...)` runs the prompt→directive→execute→observe cycle, returns
  `{content, invocations[], iterations, usage}`.
- FR-2 `BackendRole` (`needs_graph`, `needs_tools`) renders `backend.implement` with the design +
  graph context, runs the loop over the `fs` allowlist, and returns
  `{content, files[], toolCalls, contextUsed}`.
- FR-3 The role registry resolves `BACKEND` → `BackendRole`.
- FR-4 `POST /internal/agents/step` accepts `run_step_id`; the handler builds an `McpClient` for
  `needs_tools` roles and passes `run_step_id` + `project_id` into the context.
- FR-5 The gateway passes the persisted run step id as `runStepId` on `runStep`.

## 4. Non-functional requirements
- **Offline tests:** the loop is tested with a scripted provider + a fake `McpClient`; the role too.
  The route is tested with the mock provider and no `run_step_id` → zero tool calls, deterministic.
- **Boundedness:** `max_iters` cap; per-tool timeouts + permissions enforced by mcp-runtime.
- **Tenancy/safety:** all tool calls resolve to the run's project sandbox via `runStepId` (M10).

## 5. Files to create / change
**ai-engine:** `app/tools/tool_loop.py`; `app/roles/backend.py`; `app/context/format.py`
(shared graph-context formatting, reused by Architect); `app/roles/architect.py` (use shared
formatter); `app/roles/base.py` (`needs_tools`, `mcp`/`run_step_id`/`project_id` on `RoleContext`);
`app/roles/registry.py` (route BACKEND); `app/prompts/library.py` (`backend.implement`);
`app/api/agents.py` (`run_step_id`, build `McpClient`). tests: `tests/test_tool_loop.py`,
`tests/test_roles_backend.py`, `tests/test_agents_route.py`.
**api-gateway:** `src/lib/ai-engine.client.ts` (`runStepId`); `src/modules/runs/runs.service.ts`
(pass persisted step id). **contracts:** `openapi.internal.yaml` (`run_step_id`). **docs:** this file
+ roadmap.

## 6. Database changes
None. (`ToolCall` rows are written by mcp-runtime, unchanged since M9/M10.)

## 7. Backend
Tool loop over `McpClient.run_tool(runStepId, tool, input, permissions)`; Backend collects written
paths from `fs.write` successes.

## 8. Frontend
None. The existing timeline shows the step output (files + trace) and the resulting tool calls.

## 9. AI
`backend.implement` (v1): a tool-use system/task prompt with the directive protocol and the design +
graph context as labeled data (Level 8 §8).

## 10. Acceptance criteria
- [ ] The loop executes a scripted tool directive via a fake client, then finalizes on a done turn.
- [ ] Out-of-allowlist tools are refused; an `McpError` ends the loop gracefully.
- [ ] `BackendRole` reports the files it wrote and the tool-call count.
- [ ] With the mock provider and no `run_step_id`, the Backend step succeeds with zero tool calls.

## 11. Manual testing
```bash
# Seed a file the model can read, then run a BACKEND-only flow:
curl -sX POST localhost:4000/api/v1/projects/<pid>/runs -H 'content-type: application/json' \
  -H 'cookie: ...' -H 'x-csrf-token: ...' \
  -d '{"requirement":"Add a /health route","roleFlow":["BACKEND"]}' | jq
curl -s localhost:4000/api/v1/runs/<id>/steps -H 'cookie: ...' | jq '.steps[-1].output'
```

## 12. Definition of Done
- [ ] Acceptance criteria met; ruff + mypy + pytest green; vitest + typecheck + lint green.
- [ ] Contracts + roadmap updated; decisions (§2) documented.

## 13. Rollback
Route `BACKEND` back to the generic role and remove `tool_loop.py` / `backend.py` /
`backend.implement` / the `run_step_id` plumbing. No schema changes.
