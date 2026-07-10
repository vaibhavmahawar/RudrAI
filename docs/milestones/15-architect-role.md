# Milestone 15 — Architect Role

| | |
|---|---|
| **Milestone** | 15 — Architect Role |
| **Status** | Implemented |
| **Estimated effort** | 3–4 days |
| **Depends on** | [14](14-orchestrator-planner.md), [13](13-graph-traversals.md) |
| **Levels referenced** | [11](../architecture/level-11-multi-agent.md), [8](../architecture/level-8-ai.md), [10](../architecture/level-10-knowledge-graph.md) |

> **The first real role.** Replace the generic placeholder for `ARCHITECT` with a genuine
> **Architect** that produces system design + ADR output, grounded in **graph context** assembled by
> a **Context Builder** (Level 8 §4). This establishes the context-injection pattern every later role
> reuses.

---

## 1. Goal
- A **Context Builder** (`ai-engine`) assembles structural **graph context** for a step — a project
  overview plus functions/files relevant to the requirement (Level 10 traversals, M13) — within a
  simple budget, and **degrades to empty** when Neo4j is unavailable (offline-safe).
- The **Architect** role renders that context into the `architect.design` prompt and returns a
  structured design (summary, components, interfaces, ADRs, risks) with best-effort JSON parsing +
  a text fallback, plus **provenance** (which context it used, Level 8 §4).
- The orchestrator (M14) runs the Architect like any other step; the plan simply routes to it.

## 2. Design decisions
- **D1 — Context Builder lives in `ai-engine`, reads Neo4j directly.** The graph store is already in
  `ai-engine` (M12/M13). The agents/step handler builds graph context for roles that declare
  `needs_graph`, then passes it into the role as data — keeping roles pure (their only I/O is the
  model call) and unit-testable with a fake store. Memory (pgvector) context is **not** part of M15
  (its dep is 13, not 8); it layers into the same builder later.
- **D2 — Best-effort output contract.** The prompt declares a design JSON schema, but parsing is
  best-effort with a text fallback (`design: null`) so the mock/offline path stays green. Strict,
  eval-gated contracts arrive with the evaluation milestone (Level 14).
- **D3 — Graph as context, not tools.** M15 injects graph traversals as **read context** (Level 8
  §4), not model-invoked tools. The MCP tool-calling loop (Level 8 §6) lands with the Backend role
  (M16, dep 10) — Architect needs no `fs`/tool calls to design.
- **D4 — Degrade, never fail.** If Neo4j is down/empty, the Architect still runs on requirement +
  plan + prior outputs; context is simply empty. The graph is an enhancer, not a hard dependency.

## 3. Functional requirements
- FR-1 `POST /internal/agents/step` accepts an optional `project_id`; for a `needs_graph` role it
  builds graph context (overview + keyword search) scoped to that project.
- FR-2 `ArchitectRole` renders context + requirement + plan + prior outputs via `architect.design`
  and returns `{content, design, contextUsed}`.
- FR-3 The role registry resolves `ARCHITECT` to `ArchitectRole` (no longer the generic role).
- FR-4 The gateway passes `run.projectId` on every `runStep` call so context can be built.
- FR-5 With Neo4j unavailable the step still succeeds with empty context.

## 4. Non-functional requirements
- **Offline tests:** context builder unit-tested with a fake `GraphStore`; the role tested with a
  fake provider and injected context; the route tested without `project_id` (no Neo4j).
- **Determinism:** keyword extraction + context assembly are pure functions of their inputs.
- **Budget:** cap keywords, search matches, and top functions so context can't blow the window.
- **Tenancy:** all graph queries are `projectId`-scoped (unchanged from M13).

## 5. Files to create / change
**ai-engine:** `app/context/__init__.py`, `app/context/builder.py`; `app/roles/architect.py`;
`app/roles/base.py` (`needs_graph`, `graph_context`); `app/roles/registry.py` (route ARCHITECT);
`app/prompts/library.py` (`architect.design`); `app/api/agents.py` (`project_id` + build context).
tests: `tests/test_context_builder.py`, `tests/test_roles_architect.py`, `tests/test_agents_route.py`.
**api-gateway:** `src/lib/ai-engine.client.ts` (`projectId` on `AgentStepInput`);
`src/modules/runs/runs.service.ts` (pass `run.projectId`). **contracts:** `openapi.internal.yaml`
(`project_id`). **docs:** this file + roadmap.

## 6. Database changes
None.

## 7. Backend
Context Builder: `build_graph_context(store, projectId, requirement)` (pure) +
`open_graph_context(settings, projectId, requirement)` (opens the store in a threadpool, degrades to
`None`). Architect renders context and parses a design block if present.

## 8. Frontend
None. Step output (design/ADRs) is shown by the existing timeline inspector.

## 9. AI
`architect.design` (v1) with a design output contract. Graph context is labeled data (Level 8 §8).

## 10. Acceptance criteria
- [ ] A run whose plan includes ARCHITECT produces an ARCHITECT step with `content` + `contextUsed`.
- [ ] The Context Builder returns overview + de-duplicated matches for a seeded fake store.
- [ ] With no `project_id` (or Neo4j down) the Architect step still succeeds with empty context.
- [ ] A fake provider returning design JSON populates `design`; the mock echo leaves `design: null`.

## 11. Manual testing
```bash
curl -sX POST localhost:4000/api/v1/projects/<pid>/runs -H 'content-type: application/json' \
  -H 'cookie: ...' -H 'x-csrf-token: ...' -d '{"requirement":"Design a webhook subsystem","roleFlow":["ARCHITECT"]}' | jq
curl -s localhost:4000/api/v1/runs/<runId>/steps -H 'cookie: ...' | jq '.steps[] | {roleType,status,output}'
```

## 12. Definition of Done
- [ ] Acceptance criteria met; ruff + mypy + pytest green; vitest + typecheck + lint green.
- [ ] Contracts + roadmap updated; decisions (§2) documented.

## 13. Rollback
Route `ARCHITECT` back to the generic role, remove `app/context/` + `app/roles/architect.py` + the
`architect.design` prompt + the `project_id` plumbing. No schema/migration changes.
