# Milestone 14 — Orchestrator + Planner

| | |
|---|---|
| **Milestone** | 14 — Orchestrator + Planner |
| **Status** | Implemented |
| **Estimated effort** | 3–4 days |
| **Depends on** | [6](06-prompt-registry.md), [7](07-conversation-engine.md), [9](09-mcp-runtime.md) |
| **Levels referenced** | [11](../architecture/level-11-multi-agent.md), [8](../architecture/level-8-ai.md), [4](../architecture/level-4-folder-structure.md), [5](../db/level-5-database-design.md) |

> **The orchestration backbone.** Turn the M7 single-step run skeleton into a real **run state
> machine** driven by a **Planner** that decomposes a requirement into an ordered plan of role
> steps. Each step is a durable `run_step` (the Engineering Timeline); roles hand off via **shared
> run state**, never direct messaging (Level 11 §2, resolves Q1).

---

## 1. Goal
- A **Planner** role (in `ai-engine`) decomposes a requirement into an ordered plan of role steps,
  honoring an optional caller-supplied `roleFlow` and falling back to the Level 11 default flow.
- The **orchestrator** (gateway `RunsService`) executes the plan against a single run state in
  Postgres: Planner step → materialize plan → run each role step in sequence → terminal state.
- Every transition is a durable `run_step` + event; each role step reads prior step outputs (shared
  state) and writes its own output back.
- Bounded **retry policy** for transient upstream failures (Level 8 §7).

## 2. Design decisions
- **D1 — Roles in `ai-engine`; the state-machine loop in the gateway.** Per Level 4/11 the
  Engineering Roles live in `app/roles/` (each subclasses `base.Role`) and are reached through a
  stateless seam `POST /internal/agents/step`. The **durable run state** (runs/run_steps) is
  Postgres, owned by Prisma (Level 5 §0) — so the sequencing loop, persistence, and event emission
  live in the gateway `RunsService`, exactly as the M7 executor and the M8/M12/M13 stateless-compute
  pattern established. `ai-engine` stays stateless: given `{roleType, requirement, plan, priorSteps}`
  it runs one role and returns its output. This reconciles "orchestration in `ai-engine`" (Level 4
  §6) with "Postgres is the source of truth" (Level 5) — the loop is thin; the role work is in Python.
- **D2 — Planner is real; downstream roles are a generic placeholder for M14.** `PlannerRole`
  produces a genuine ordered plan (parsed/validated model output, or the default flow). All
  non-planner roles run through a single `GenericRole` that renders a role-parameterized prompt and
  returns a structured text output. **M15–M21 replace each role** with its real prompt, tools
  (via MCP), memory/graph context, and output contract — swapping the registry entry, not the loop.
- **D3 — Deterministic offline.** The mock provider echoes its input, which isn't a valid plan, so
  `PlannerRole` falls back to the default flow — making the whole run reproducible with no network.
  A fake provider returning plan JSON exercises the parse path in unit tests.
- **D4 — Prompts are template files in `app/prompts/` for M14.** Role prompts live in
  `app/prompts/library.py` (keyed + versioned), rendered by the existing deterministic `render()`.
  `run_steps.promptId` (a Postgres FK) stays null; the prompt key + version are recorded in the step
  output metadata. DB-backed prompt binding is layered in with the prompt-registry integration later.
- **D5 — Context Builder deferred.** M14 deps are 6/7/9, not 8/10. Steps receive
  requirement + plan + prior outputs only. Graph/memory context injection (Level 8 §4) is added
  per-role starting M15 (which depends on 13).
- **D6 — Approval/eval states deferred.** `AWAITING_APPROVAL` (M24) and the eval gate (Level 14, a
  later milestone) are out of scope; M14 terminal states are COMPLETED / FAILED / CANCELLED.

## 3. Functional requirements
- FR-1 `POST /internal/agents/step` (token-guarded) runs one role: PLANNER returns
  `{plan:[{roleType,title}]}`; other roles return `{content}`; plus reasoningSummary, prompt
  key/version, provider/model/usage.
- FR-2 `POST /api/v1/projects/:id/runs` starts a run (unchanged surface) that now: runs the Planner,
  persists the plan as the PLANNER step output, materializes the plan into PENDING role steps, and
  executes them in order.
- FR-3 Each role step transitions PENDING→RUNNING→SUCCEEDED|FAILED and emits AgentStarted /
  AgentFinished; the run ends RunFinished (COMPLETED) or RunFailed.
- FR-4 An optional `roleFlow` on the start request overrides the Planner's decomposition.
- FR-5 Transient upstream failures retry with bounded attempts; exhausted → step + run FAILED.
- FR-6 A cancel between steps stops the loop (no terminal overwrite of CANCELLED).

## 4. Non-functional requirements
- **Determinism/replayability:** shared-state hand-off; every step + attempt is a durable record.
- **Offline tests:** mock provider + fake seams; no network, no API keys.
- **Tenancy/authz:** unchanged from M7 (MEMBER on the project; run access via project org).
- **Least privilege:** roles cannot call each other; the generic role has no tools in M14.

## 5. Files to create / change
**ai-engine:** `app/roles/__init__.py`, `app/roles/base.py`, `app/roles/planner.py`,
`app/roles/generic.py`, `app/roles/registry.py`, `app/prompts/library.py`, `app/api/agents.py`;
`app/main.py` (mount). tests: `tests/test_roles_planner.py`, `tests/test_agents_route.py`.
**api-gateway:** `src/lib/ai-engine.client.ts` (+`runStep`), `src/modules/runs/runs.schema.ts`
(+`roleFlow`), `src/modules/runs/runs.service.ts` (state machine); update fake-ai-engine stubs.
tests: `runs.service.test.ts`. **contracts:** `openapi.internal.yaml` (agents/step),
`openapi.public.yaml` (roleFlow on start). **docs:** this file + roadmap.

## 6. Database changes
None. Uses existing `runs` / `run_steps` (M7). No migration.

## 7. Backend
`RunsService.executeRun` becomes the state machine (§2 D1). `ai-engine` gains `roles/` +
`agents/step`. The plan is capped (≤ 12 steps); unknown role types are dropped; an empty plan falls
back to the default flow.

## 8. Frontend
None in scope. The timeline already renders steps/events (M7); it now shows multiple role steps.

## 9. AI
Planner prompt `planner.plan` (v1) + generic role prompt `role.generic` (v1) in `app/prompts/`.

## 10. Acceptance criteria
- [ ] A run with the mock provider produces a PLANNER step then the default role steps, all SUCCEEDED,
      run COMPLETED.
- [ ] A supplied `roleFlow` is reflected exactly in the executed steps.
- [ ] A fake provider returning plan JSON drives the Planner parse path (validated role types).
- [ ] An unreachable ai-engine fails the step after bounded retries and marks the run FAILED.
- [ ] Cancelling mid-run stops the loop and leaves status CANCELLED.

## 11. Manual testing
```bash
curl -sX POST localhost:4000/api/v1/projects/<pid>/runs -H 'content-type: application/json' \
  -H 'cookie: ...' -H 'x-csrf-token: ...' \
  -d '{"requirement":"Add a health endpoint","roleFlow":["ARCHITECT","BACKEND","QA"]}' | jq
curl -s localhost:4000/api/v1/runs/<runId>/steps -H 'cookie: ...' | jq
```

## 12. Definition of Done
- [ ] Acceptance criteria met; ruff + mypy + pytest green; vitest + typecheck + lint green.
- [ ] Contracts + roadmap updated; decisions (§2) documented.

## 13. Rollback
Revert `RunsService.executeRun` to the M7 single-step body, remove `app/roles/` + `agents/step` +
the `runStep` client method and `roleFlow`. No schema/migration changes.
