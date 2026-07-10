# Milestone 18 — QA Role

| | |
|---|---|
| **Milestone** | 18 — QA Role |
| **Status** | Implemented |
| **Estimated effort** | 4–5 days |
| **Depends on** | [16](16-backend-role.md), [10](10-filesystem-tool.md), [9](09-mcp-runtime.md) |
| **Levels referenced** | [11](../architecture/level-11-multi-agent.md), [9](../architecture/level-9-mcp.md §5), [8](../architecture/level-8-ai.md §6) |

> **The first role that runs code.** QA generates tests via `fs` tools and executes the suite through
> a new **constrained command-execution tool** (`proc.run`) in mcp-runtime, then reports pass/fail.

---

## 1. Goal
- A new mcp-runtime tool `proc.run`: run a command in the project sandbox with an **executable
  allowlist**, `spawn` (no shell), hard timeout, and output caps. Permission `proc:exec`, danger
  `high`.
- A `QARole` that writes tests (fs tools) and runs them (`proc.run`), surfacing
  `{files, testRuns[], passed}` in its step output.
- The tool loop retains each tool's result output so QA can read `exitCode`.

## 2. Design decisions
- **D1 — Constrained runner, not a shell.** `proc.run` spawns an argv (`command` + `args[]`) with
  `shell: false`, rejecting any executable not on `PROC_ALLOWLIST` (default: common test runners).
  No shell means no `;`/`|`/`$()` injection; the cwd is jailed to `WORKSPACE_ROOT/{projectId}` via the
  existing sandbox. A minimal env (`PATH` only) is passed. This is the safe subset of "run tests".
- **D2 — Sandbox + limits over isolation.** OS/container isolation remains deferred (Level 9 MCP1);
  M18's guarantees are the allowlist, no-shell argv, sandbox cwd, `timeoutMs` (executor abort kills
  the child), and capped stdout/stderr. Documented as such — this is not a hostile-code sandbox yet.
- **D3 — QA is a `CodingRole` + an output hook.** QA reuses the shared loop/base (M17) with an
  expanded allowlist (`fs.* + proc.run`) and grant (`fs:read, fs:write, proc:exec`), plus an
  `_augment_output` hook that derives `testRuns`/`passed` from the loop's tool results.
- **D4 — `pass/fail` from exit codes.** A `proc.run` invocation "passed" when it SUCCEEDED with
  `exitCode == 0`; the step `passed` is true only if ≥1 run and all runs passed. Offline/mock runs
  make zero tool calls → `passed: false`, `testRuns: []`.

## 3. Functional requirements
- FR-1 `proc.run` validates `command` against the allowlist, runs argv in the sandbox cwd, and
  returns `{exitCode, stdout, stderr, timedOut}` (truncated to caps).
- FR-2 A non-allowlisted command, or a cwd escape, fails the tool (never executes).
- FR-3 The executor's timeout aborts the child; a non-zero exit is a normal (SUCCEEDED) result with a
  non-zero `exitCode` — the command ran.
- FR-4 `run_tool_loop` records each invocation's result `output`.
- FR-5 `QARole` writes test files and runs them, returning `{content, files[], toolCalls, testRuns[],
  passed, contextUsed}`; the registry resolves `QA` → `QARole`.

## 4. Non-functional requirements
- **Offline tests:** `proc.run` handler tested with `node` (guaranteed present) as the allowlisted
  command; QA tested with a scripted provider + fake `McpClient`. No network.
- **Safety:** no shell; allowlist enforced; sandbox cwd; timeout + output caps.
- **Boundedness:** `timeoutMs` (30s), stdout/stderr caps, loop `max_iters` unchanged.

## 5. Files to create / change
**mcp-runtime:** `src/tools/proc/index.ts` (new tool); `src/config/env.ts` (`PROC_ALLOWLIST`);
`src/app.ts` (register). tests: `src/tools/proc/index.test.ts`.
**ai-engine:** `app/tools/tool_loop.py` (`ToolInvocation.output`); `app/roles/coding.py`
(`_augment_output` hook); `app/roles/qa.py` (new); `app/roles/registry.py` (route QA);
`app/prompts/library.py` (`qa.test`). tests: `tests/test_roles_qa.py`, `tests/test_agents_route.py`.
**docs:** this file + roadmap.

## 6. Database changes
None. (`proc.run` writes `tool_calls` rows via the executor like any tool.)

## 7. Backend
No gateway changes — QA rides M16 orchestration; the `proc:exec` grant is set by the role and
enforced by the executor.

## 8. Frontend
None. The timeline shows QA's step output (files + test runs + pass/fail) and its tool calls.

## 9. AI
`qa.test` (v1): a tool-use prompt that writes tests then runs them via `proc.run`, with the M16
directive protocol and design + graph context as labeled data.

## 10. Acceptance criteria
- [ ] `proc.run` runs an allowlisted command in the sandbox and returns its exit code + output.
- [ ] A non-allowlisted command and a cwd escape both fail without executing.
- [ ] `QARole` reports written test files and `testRuns`/`passed` from a scripted provider.
- [ ] With the mock provider / no `run_step_id`, the QA step succeeds with zero tool calls.

## 11. Manual testing
```bash
curl -sX POST localhost:4000/api/v1/projects/<pid>/runs -H 'content-type: application/json' \
  -H 'cookie: ...' -H 'x-csrf-token: ...' \
  -d '{"requirement":"Add tests for the health route","roleFlow":["BACKEND","QA"]}' | jq
curl -s localhost:4000/api/v1/runs/<id>/steps -H 'cookie: ...' | jq '.steps[-1].output'
```

## 12. Definition of Done
- [ ] Acceptance criteria met; mcp-runtime + ai-engine + gateway suites green.
- [ ] Roadmap updated; decisions (§2) — especially the `proc.run` safety model — documented.

## 13. Rollback
Route `QA` back to the generic role; remove `qa.py` + `qa.test`; unregister `proc.run` and drop
`PROC_ALLOWLIST`. The `_augment_output` hook + `ToolInvocation.output` are additive and can stay.
