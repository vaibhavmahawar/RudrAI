# Milestone 17 — Frontend Engineer Role

| | |
|---|---|
| **Milestone** | 17 — Frontend Engineer Role |
| **Status** | Implemented |
| **Estimated effort** | 2–3 days |
| **Depends on** | [16](16-backend-role.md), [14](14-orchestrator-planner.md), [10](10-filesystem-tool.md) |
| **Levels referenced** | [11](../architecture/level-11-multi-agent.md), [8](../architecture/level-8-ai.md §6) |

> **Frontend as a sibling of Backend.** Reuse the MCP tool-calling loop (M16) for UI/component
> generation. The main new surface is a shared **`CodingRole`** base that both Backend and Frontend
> (and later QA/Security/Docs/DevOps) extend — a role becomes "prompt + allowlist" rather than a
> re-implementation of the loop.

---

## 1. Goal
- Extract a reusable **`CodingRole`** base: renders a role prompt with design + graph context, runs
  the tool loop over an `fs` allowlist, and returns `{content, files[], toolCalls, contextUsed}`.
- Refactor `BackendRole` onto it (no behaviour change) and add `FrontendRole` (component generation)
  as a thin subclass with its own `frontend.build` prompt.
- Register `FRONTEND` → `FrontendRole`.

## 2. Design decisions
- **D1 — Shared base, per-role prompt/allowlist.** The tool loop, file-collection, graph formatting,
  and result shape are identical across code-writing roles; only the prompt, default title, tool
  allowlist, and permissions differ. Encoding that as class attributes on `CodingRole` keeps M18–21
  to "add a prompt + subclass".
- **D2 — Same tool allowlist as Backend.** Frontend reads/searches/writes the workspace via the same
  `fs.*` tools and `["fs:read","fs:write"]` grant; the difference is the prompt's intent
  (components, styles, wiring) — not new tools. New tools (e.g. a preview/build tool) are out of
  scope here.
- **D3 — Design context = Architect (fallback last prior).** Frontend consumes the Architect design
  from shared state, same selector as Backend; richer cross-role context (e.g. Backend's API shapes)
  layers in with the Context Builder later.

## 3. Functional requirements
- FR-1 `CodingRole` implements `run()` generically from class attributes (`prompt_key`,
  `allowed_tools`, `permissions`, `default_title`).
- FR-2 `BackendRole` and `FrontendRole` are thin subclasses; behaviour of Backend is unchanged.
- FR-3 The registry resolves `FRONTEND` → `FrontendRole`.
- FR-4 With the mock provider / no `run_step_id`, a Frontend step succeeds with zero tool calls.

## 4. Non-functional requirements
- **Offline tests:** Frontend tested with a scripted provider + fake `McpClient`, same as Backend.
- **No regressions:** existing Backend tests pass unchanged; generic-role tests move to a role that
  is still generic (`DEVOPS`).

## 5. Files to create / change
**ai-engine:** `app/roles/coding.py` (new base + shared `_design_text`); `app/roles/backend.py`
(subclass); `app/roles/frontend.py` (new); `app/roles/registry.py` (route FRONTEND);
`app/prompts/library.py` (`frontend.build`). tests: `tests/test_roles_frontend.py`,
`tests/test_roles_planner.py` + `tests/test_agents_route.py` (generic cases → DEVOPS). **docs:** this
file + roadmap.

## 6. Database changes
None.

## 7. Backend
No gateway changes — Frontend rides the M16 orchestration + tool plumbing unchanged.

## 8. Frontend
None (platform UI). Generated components land in the project workspace via `fs.write`.

## 9. AI
`frontend.build` (v1): a tool-use prompt oriented to UI/components, reusing the M16 directive
protocol and design + graph context as labeled data.

## 10. Acceptance criteria
- [ ] `FrontendRole` writes component files and reports the tool-call count via a scripted provider.
- [ ] Backend behaviour/tests are unchanged after the refactor.
- [ ] With the mock provider and no `run_step_id`, the Frontend step succeeds with zero tool calls.

## 11. Manual testing
```bash
curl -sX POST localhost:4000/api/v1/projects/<pid>/runs -H 'content-type: application/json' \
  -H 'cookie: ...' -H 'x-csrf-token: ...' \
  -d '{"requirement":"Build a settings page","roleFlow":["ARCHITECT","FRONTEND"]}' | jq
```

## 12. Definition of Done
- [ ] Acceptance criteria met; ruff + mypy + pytest green; vitest + typecheck + lint green.
- [ ] Roadmap updated; decisions (§2) documented.

## 13. Rollback
Route `FRONTEND` back to the generic role; remove `frontend.py` + `frontend.build`. The `CodingRole`
refactor can stay (Backend-only) or revert to the inline M16 implementation.
