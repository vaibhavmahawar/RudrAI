# Milestone 21 — DevOps Role

| | |
|---|---|
| **Milestone** | 21 — DevOps Role |
| **Status** | Implemented |
| **Estimated effort** | 2 days |
| **Depends on** | [16](16-backend-role.md) |
| **Levels referenced** | [11](../architecture/level-11-multi-agent.md), [8](../architecture/level-8-ai.md §6) |

> **The last Engineering Role.** DevOps generates CI/CD pipelines, Dockerfiles, and deploy configs
> as a thin write-capable `CodingRole`. After M21 **all 8 roles are real** — the generic placeholder
> is only a defensive fallback, no longer part of any planned flow.

---

## 1. Goal
- A `DevOpsRole` (write-capable) that reads the workspace + design and writes CI/CD + container +
  deploy configuration, returning the standard `CodingRole` shape.
- Register `DEVOPS` → `DevOpsRole`; retire the generic placeholder from the default flow.

## 2. Design decisions
- **D1 — Thin `CodingRole`.** DevOps writes files like Backend/Frontend/Docs; only the prompt intent
  differs (pipelines, Dockerfiles, manifests).
- **D2 — Config generation, not execution.** M21 generates deploy artifacts; actually running a
  pipeline/deploy is out of scope (real deployment integration is a later, infra-gated concern).
- **D3 — Keep `GenericRole` as a fallback.** All `ROLE_TYPES` now resolve to real roles; `GenericRole`
  remains only for defensive resolution of an unmapped type and is exercised by a direct unit test.
- **D4 — PR flow wired through the role, push deferred.** DevOps gets `github.readRepo` +
  `github.openPR` in its allowlist (`github:read`, `github:pr`) and surfaces an opened PR as
  `output.pullRequest`. **However**, `github.openPR` only opens a PR against an **already-pushed**
  head branch — the platform has **no git commit/branch/push capability** yet (the workspace is a
  bare directory; repo clone/push is deferred, Level 9 MCP1 / M12 D4). So auto-PR-from-workspace is
  not yet end-to-end; that awaits a future git-push tool/milestone. This milestone wires the PR
  *capability* through the established role→tool seam without faking a push.

## 3. Functional requirements
- FR-1 `DevOpsRole` renders `devops.deploy` with design + graph context and writes configs via the
  tool loop; the registry resolves `DEVOPS` → `DevOpsRole`.
- FR-2 With the mock provider / no `run_step_id`, a DevOps step succeeds with zero tool calls.
- FR-3 Every `ROLE_TYPES` value resolves to a real (non-generic) role.
- FR-4 DevOps may call `github.openPR` (grant `github:pr`); a successful call surfaces as
  `output.pullRequest = {number, url}` (else `null`).

## 4. Non-functional requirements
- Offline tests: scripted provider + fake `McpClient`; no network. Other roles unaffected.

## 5. Files to create / change
**ai-engine:** `app/roles/devops.py`; `app/roles/registry.py` (route DEVOPS);
`app/prompts/library.py` (`devops.deploy`). tests: `tests/test_roles_devops.py`, and migrate the
generic route/resolve tests off `DEVOPS` (generic is now covered by a direct unit test). **docs:**
this file + roadmap.

## 6. Database changes
None.

## 7. Backend
No gateway changes.

## 8. Frontend
None. Generated CI/CD + deploy files land in the workspace via `fs.write`.

## 9. AI
`devops.deploy` (v1): a tool-use prompt oriented to CI/CD, containers, and deploy config, reusing
the M16 directive protocol.

## 10. Acceptance criteria
- [ ] `DevOpsRole` writes config files and reports the tool-call count via a scripted provider.
- [ ] With the mock provider / no `run_step_id`, the DevOps step succeeds with zero tool calls.
- [ ] All eight `ROLE_TYPES` resolve to real roles.

## 11. Manual testing
```bash
curl -sX POST localhost:4000/api/v1/projects/<pid>/runs -H 'content-type: application/json' \
  -H 'cookie: ...' -H 'x-csrf-token: ...' \
  -d '{"requirement":"Add a CI pipeline and Dockerfile","roleFlow":["DEVOPS"]}' | jq
```

## 12. Definition of Done
- [ ] Acceptance criteria met; ruff + mypy + pytest green; gateway suite unaffected.
- [ ] Roadmap updated; all Engineering Roles marked real.

## 13. Rollback
Route `DEVOPS` back to the generic role; remove `devops.py` + `devops.deploy`.
