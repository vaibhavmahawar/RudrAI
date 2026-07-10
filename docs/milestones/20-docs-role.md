# Milestone 20 — Documentation Role

| | |
|---|---|
| **Milestone** | 20 — Documentation Role |
| **Status** | Implemented |
| **Estimated effort** | 2 days |
| **Depends on** | [16](16-backend-role.md), [17](17-frontend-role.md) |
| **Levels referenced** | [11](../architecture/level-11-multi-agent.md), [8](../architecture/level-8-ai.md §6) |

> **Docs as a write-capable sibling.** A thin `CodingRole` that generates READMEs/ADRs/docs from the
> requirement, prior outputs, and graph context — reusing the M16 tool loop and `fs` allowlist.

---

## 1. Goal
- A `DocsRole` (write-capable) that reads the workspace + design and writes documentation files,
  returning `{content, files[], toolCalls, contextUsed}` (the standard `CodingRole` shape).
- Register `DOCS` → `DocsRole` with a docs-oriented `docs.write` prompt.

## 2. Design decisions
- **D1 — Thin `CodingRole`.** Docs writes files like Backend/Frontend; only the prompt intent
  differs (READMEs, ADRs, module docs). No new tools or output shape.
- **D2 — Same `fs` allowlist + grant.** `fs.read/list/search/write`, `["fs:read","fs:write"]`.

## 3. Functional requirements
- FR-1 `DocsRole` renders `docs.write` with design + graph context and writes docs via the tool
  loop; the registry resolves `DOCS` → `DocsRole`.
- FR-2 With the mock provider / no `run_step_id`, a Docs step succeeds with zero tool calls.

## 4. Non-functional requirements
- Offline tests: scripted provider + fake `McpClient`; no network. Backend/Frontend unaffected.

## 5. Files to create / change
**ai-engine:** `app/roles/docs.py`; `app/roles/registry.py` (route DOCS);
`app/prompts/library.py` (`docs.write`). tests: `tests/test_roles_docs.py`. **docs:** this file +
roadmap.

## 6. Database changes
None.

## 7. Backend
No gateway changes.

## 8. Frontend
None. Generated docs land in the workspace via `fs.write`.

## 9. AI
`docs.write` (v1): a tool-use prompt oriented to documentation, reusing the M16 directive protocol.

## 10. Acceptance criteria
- [ ] `DocsRole` writes doc files and reports the tool-call count via a scripted provider.
- [ ] With the mock provider / no `run_step_id`, the Docs step succeeds with zero tool calls.

## 11. Manual testing
```bash
curl -sX POST localhost:4000/api/v1/projects/<pid>/runs -H 'content-type: application/json' \
  -H 'cookie: ...' -H 'x-csrf-token: ...' \
  -d '{"requirement":"Document the API","roleFlow":["DOCS"]}' | jq
```

## 12. Definition of Done
- [ ] Acceptance criteria met; ruff + mypy + pytest green; gateway suite unaffected.
- [ ] Roadmap updated.

## 13. Rollback
Route `DOCS` back to the generic role; remove `docs.py` + `docs.write`.
