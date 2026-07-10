# Milestone 10 — Filesystem Tool

| | |
|---|---|
| **Milestone** | 10 — Filesystem Tool |
| **Status** | Implemented |
| **Estimated effort** | 2–3 days |
| **Depends on** | [Milestone 9](09-mcp-runtime.md) |
| **Levels referenced** | [4](../architecture/level-4-folder-structure.md), [9](../architecture/level-9-mcp-runtime.md) |

> **The first real tools.** Four filesystem tools — `fs.read`, `fs.write`, `fs.list`, `fs.search` —
> register into the M9 runtime and run inside a **per-project workspace jail** (`WORKSPACE_ROOT/
> {projectId}`). Path traversal, absolute paths, and symlink escapes are rejected before any I/O.
> Reads/list/search are idempotent; `fs.write` is not. No new pipeline, DB, or API surface — just
> new registry entries plus the sandbox (Level 9 §5, Level 4 §5/§10).

---

## 1. Goal
- `fs.read {path}` → file contents (UTF-8, size-capped).
- `fs.write {path, content}` → create/overwrite a file (parent dirs created).
- `fs.list {path?}` → directory entries (name, type, size).
- `fs.search {query, path?, maxResults?}` → substring matches across text files (path, line, text).
- All jailed to `WORKSPACE_ROOT/{projectId}`; escapes rejected → `FAILED` (safe message).

## 2. Design decisions
- **D1 — Per-project workspace jail.** `WORKSPACE_ROOT` (mcp-runtime env) + the request's
  `projectId` (from the resolved step) form the root. Every path is resolved and must stay inside
  it; absolute inputs and `..` escapes throw. Existing targets are `realpath`-checked to defeat
  symlink escapes. Container-level isolation (gVisor/nsjail) stays deferred (Level 9 MCP1).
- **D2 — Scopes.** `fs.read`/`fs.list`/`fs.search` require `fs:read`; `fs.write` requires
  `fs:write`. Enforced by the M9 permission intersection — no new code.
- **D3 — Idempotency.** Reads/list/search are `idempotent: true` (retryable); `fs.write` is
  `idempotent: false, maxRetries: 0` (never auto-retried, per Level 9 §5).
- **D4 — Bounds.** `fs.read` caps at 1 MiB; `fs.search` scans up to a bounded number of files and
  skips binary/oversized files; results are capped. Keeps a tool call cheap and safe.
- **D5 — No new surface.** Tools are registry entries (Level 4 §10); discovery already returns them
  through the M9 `/internal/tools` contract. No DB, no OpenAPI change.

## 3. Functional requirements
- FR-1 `registerFilesystemTools(registry, workspaceRoot)` adds the four tools at boot.
- FR-2 Path resolution jails to `WORKSPACE_ROOT/{projectId}`; traversal/absolute/symlink escape →
  a generic "path escapes the project workspace" error (`FAILED`; no absolute path leaked).
- FR-3 `fs.write` creates missing parent directories and reports bytes written.
- FR-4 `fs.read` of a missing file → `FAILED` (not found); of a directory → `FAILED`.
- FR-5 `fs.list` default path is the workspace root; returns entries sorted, typed.
- FR-6 `fs.search` returns `{ matches: [{path, line, text}] }`, capped, text files only.

## 4. Non-functional requirements
- **Least privilege / deny by default** inherited from M9 (missing scope → `DENIED`).
- **No escape:** the jail is the only way to the disk; verified by traversal + symlink tests.
- **Bounded I/O:** size/result caps prevent a single call from reading the world.
- **Offline + hermetic tests:** each test uses a `mkdtemp` workspace; nothing touches real repos.

## 5. Files to create / change
**mcp-runtime:** `src/config/env.ts` (`WORKSPACE_ROOT`); `src/tools/filesystem/sandbox.ts`
(path jail); `src/tools/filesystem/index.ts` (the four tools + `registerFilesystemTools`);
`src/app.ts` (register them); `src/tools/filesystem/*.test.ts`.
**env:** `.env`, `.env.example` (`WORKSPACE_ROOT`).

## 6. Database changes
None.

## 7. Backend
`sandbox.ts` exposes `projectRoot(root, projectId)` and `resolveInWorkspace(root, projectId, rel)`
(string-jail + `realpath` containment for existing paths), throwing `PathEscapeError`. Each tool's
handler resolves its path through the sandbox, performs the `node:fs/promises` op, and returns a
plain JSON result. `registerFilesystemTools` closes over `workspaceRoot`; the M9 executor handles
validation, permissions, timeout, retry, and tracing unchanged.

## 8. Frontend
None (tool results appear in the Timeline inspector, M23).

## 9. AI
None. Roles will grant `fs:*` scopes and call these via the M9 seam once orchestration lands (M14).

## 10. Acceptance criteria
- [ ] Discovery lists `fs.read/write/list/search` with `fs:*` `requiredPermissions`.
- [ ] `fs.write` then `fs.read` round-trips content; `fs.list` shows the new file.
- [ ] `fs.search` finds a substring and returns path + line + text.
- [ ] `../` / absolute path / symlink-escape → `FAILED` with a safe message; no write outside root.
- [ ] Missing `fs:write` scope → `DENIED` (M9 behavior) with no file created.
- [ ] `fs.read` > 1 MiB or on a directory → `FAILED`.

## 11. Manual testing
```bash
TOKEN=$(grep '^INTERNAL_TOKEN' .env | cut -d= -f2)
run(){ curl -sX POST localhost:4100/internal/tools/run -H "x-internal-token: $TOKEN" \
  -H 'content-type: application/json' -d "$1" | jq; }
run '{"runStepId":"<step>","toolName":"fs.write","input":{"path":"a/b.txt","content":"hi"},"permissions":["fs:write"]}'
run '{"runStepId":"<step>","toolName":"fs.read","input":{"path":"a/b.txt"},"permissions":["fs:read"]}'
run '{"runStepId":"<step>","toolName":"fs.read","input":{"path":"../../../etc/passwd"},"permissions":["fs:read"]}'  # FAILED
```

## 12. Definition of Done
- [ ] Acceptance criteria met; sandbox + tool unit tests green.
- [ ] typecheck + lint clean (mcp-runtime); discovery includes the fs tools.

## 13. Rollback
Remove `src/tools/filesystem/`, its registration in `app.ts`, and `WORKSPACE_ROOT`. The runtime
falls back to the mock tools only. No schema or contract to revert.
