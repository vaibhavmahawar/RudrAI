# Milestone 19 — Security Role

| | |
|---|---|
| **Milestone** | 19 — Security Role |
| **Status** | Implemented |
| **Estimated effort** | 2–3 days |
| **Depends on** | [16](16-backend-role.md), [13](13-graph-traversals.md) |
| **Levels referenced** | [11](../architecture/level-11-multi-agent.md), [8](../architecture/level-8-ai.md §6) |

> **The first read-only reviewer.** Security inspects the workspace (`fs.read`/`fs.search`/`fs.list`)
> and graph context for vulnerabilities, secrets, and authz gaps, then emits **structured findings**
> — it never writes files or runs commands.

---

## 1. Goal
- A `SecurityRole` that reuses the tool loop with a **read-only** allowlist
  (`fs.read/fs.list/fs.search`, grant `fs:read`) and produces
  `{content, findings[], toolCalls, contextUsed}`.
- Findings are best-effort parsed from the model output (`{"findings": [...]}`) with a text fallback.

## 2. Design decisions
- **D1 — Read-only by construction.** The role's allowlist excludes `fs.write`/`proc.run` and it
  grants only `fs:read`; the loop refuses anything else and the executor enforces the grant. A review
  role cannot mutate the workspace even if the model tries.
- **D2 — `SecurityRole` = `CodingRole` + findings hook.** It reuses the shared loop/base and the
  `_augment_output` hook (M18) to parse findings; it drops the `files` field (always empty for a
  read-only role) and adds `findings`.
- **D3 — Best-effort findings contract.** The prompt requests a findings JSON schema (severity,
  title, file, line, recommendation); parsing degrades to `[]` when absent (mock/offline). Strict,
  eval-gated grading arrives with the evaluation milestone.

## 3. Functional requirements
- FR-1 `SecurityRole` renders `security.review` with the design + graph context, runs the loop over
  the read-only allowlist, and returns `findings[]` (capped) plus provenance.
- FR-2 The registry resolves `SECURITY` → `SecurityRole`.
- FR-3 With the mock provider / no `run_step_id`, a Security step succeeds with `findings: []` and
  zero tool calls.

## 4. Non-functional requirements
- **Offline tests:** scripted provider (+ fake `McpClient` for the read path); no network.
- **Safety:** read-only allowlist + `fs:read` only; no write/exec capability.
- **Boundedness:** findings capped; loop `max_iters` unchanged.

## 5. Files to create / change
**ai-engine:** `app/roles/security.py` (new); `app/roles/registry.py` (route SECURITY);
`app/prompts/library.py` (`security.review`). tests: `tests/test_roles_security.py`,
`tests/test_agents_route.py`. **docs:** this file + roadmap.

## 6. Database changes
None.

## 7. Backend
No gateway changes — Security rides M16 orchestration and the read-only `fs:read` grant.

## 8. Frontend
None. The timeline shows the Security step's findings + tool calls.

## 9. AI
`security.review` (v1): a read-only review prompt with a findings output contract, reusing the M16
directive protocol and design + graph context as labeled data.

## 10. Acceptance criteria
- [ ] `SecurityRole` parses findings from a scripted provider and reports tool calls.
- [ ] The role is read-only (no `fs.write`/`proc.run`; grant is `fs:read` only).
- [ ] With the mock provider / no `run_step_id`, the Security step succeeds with `findings: []`.

## 11. Manual testing
```bash
curl -sX POST localhost:4000/api/v1/projects/<pid>/runs -H 'content-type: application/json' \
  -H 'cookie: ...' -H 'x-csrf-token: ...' \
  -d '{"requirement":"Review the auth module","roleFlow":["SECURITY"]}' | jq
curl -s localhost:4000/api/v1/runs/<id>/steps -H 'cookie: ...' | jq '.steps[-1].output.findings'
```

## 12. Definition of Done
- [ ] Acceptance criteria met; ruff + mypy + pytest green; gateway suite unaffected.
- [ ] Roadmap updated; decisions (§2) documented.

## 13. Rollback
Route `SECURITY` back to the generic role; remove `security.py` + `security.review`.
