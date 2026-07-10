# Milestone 11 — GitHub Tool

| | |
|---|---|
| **Milestone** | 11 — GitHub Tool |
| **Status** | Implemented |
| **Estimated effort** | 2–3 days |
| **Depends on** | [Milestone 4](04-repositories-integrations.md), [Milestone 4b](04b-repository-validation.md), [Milestone 9](09-mcp-runtime.md) |
| **Levels referenced** | [4](../architecture/level-4-folder-structure.md), [9](../architecture/level-9-mcp-runtime.md), [11](../architecture/level-11-engineering-roles.md) |

> **The first networked tools.** Three GitHub tools — `github.readRepo`, `github.openPR`,
> `github.comment` — register into the M9 runtime and are **scoped to the project's connected repo
> plus its stored integration token** (Level 9 §4), decrypted at use. `readRepo` is idempotent;
> `openPR`/`comment` mutate external state and are never auto-retried. Because `mcp-runtime` is the
> first consumer of the M4 GitHub code outside `api-gateway`, this milestone **promotes `SecretBox`
> and the GitHub HTTP client into `@rudra/shared`** (Level 4 forbids cross-app imports).

---

## 1. Goal
- `github.readRepo {path?, ref?}` → repo metadata (`fullName`, `defaultBranch`, `private`); with a
  `path`, also the decoded file contents.
- `github.openPR {title, head, base?, body?}` → `{ number, url }` (opens a pull request).
- `github.comment {issueNumber, body}` → `{ id, url }` (comments on an issue/PR).
- Each resolves `projectId` → the project's connected `Repository` (owner/repo) + decrypted
  `Integration` token; no repo/token → `FAILED` with a safe message.

## 2. Design decisions
- **D1 — Promote shared code.** `SecretBox`/`last4` → `@rudra/shared/crypto`; the GitHub client
  (`GitHubClient`, `HttpGitHubClient`, `GitHubApiError`, `GitHubRepoInfo`) → `@rudra/shared/github`.
  `api-gateway`'s `lib/secret-box.ts` and `lib/github.ts` become thin re-export shims so existing
  imports/tests are untouched. Rationale: this code is framework-agnostic and now has two consumers.
- **D2 — Two client interfaces.** The existing narrow `GitHubClient` (`getRepo` only, used by M4b
  validation) is preserved; a wider `GitHubToolClient extends GitHubClient` adds `getContent`,
  `openPR`, `comment`. `HttpGitHubClient` implements the wide one — so api-gateway's read-only
  fakes stay valid while the tools get the write methods.
- **D3 — Credential resolution in mcp-runtime.** `mcp-runtime` already owns a Prisma client; a
  `GitHubResolver` reads `Integration`(GITHUB) + the project's `Repository`, decrypts the token with
  its own `SecretBox(INTEGRATION_ENC_KEY)`. No api-gateway HTTP hop for secrets.
- **D4 — Scopes & danger.** `github.readRepo` → `github:read` (idempotent, low). `github.openPR` →
  `github:pr` (non-idempotent, **high**). `github.comment` → `github:pr` (non-idempotent, medium).
  `github:pr` matches Level 11's DevOps allowlist; `github:read` is introduced here for reads.
- **D5 — Repo selection.** Uses the project's single connected (non-deleted) repository. Multi-repo
  disambiguation is deferred (a later `repo` input can be added without breaking the contract).
- **D6 — No new surface.** Tools are registry entries (Level 4 §10); discovery already returns them
  via the M9 `/internal/tools` contract. No DB migration, no OpenAPI change.

## 3. Functional requirements
- FR-1 `registerGitHubTools(registry, client, resolver)` adds the three tools at boot.
- FR-2 The resolver returns `{ owner, repo, token }` for a project; missing integration → error
  `no GitHub integration for this project`; missing repository → `no repository connected`.
- FR-3 `github.readRepo` without `path` returns metadata; with `path` returns decoded file text
  (base64→utf8); a directory path → `FAILED`.
- FR-4 `github.openPR` POSTs a PR and returns `{ number, url }`; never retried.
- FR-5 `github.comment` POSTs an issue comment and returns `{ id, url }`; never retried.
- FR-6 Upstream GitHub non-2xx → `GitHubApiError(status)` → tool `FAILED` (Level 9 §7); the token is
  never logged or echoed back.

## 4. Non-functional requirements
- **Least privilege:** missing scope → `DENIED` (M9 intersection), no network call made.
- **Secrets at rest:** token only decrypted in-process at use; never persisted in `tool_calls`
  input/output, never logged.
- **Bounded I/O:** AbortController timeout per call (reused from M4b); file reads size-guarded.
- **Offline + hermetic tests:** inject a fake `GitHubToolClient` and a fake resolver; nothing hits
  the network or a real repo.

## 5. Files to create / change
**shared:** `packages/shared/src/crypto.ts`, `packages/shared/src/github.ts`, `src/index.ts`.
**api-gateway:** `src/lib/secret-box.ts`, `src/lib/github.ts` → re-export shims (behaviour unchanged).
**mcp-runtime:** `src/config/env.ts` (`INTEGRATION_ENC_KEY`); `src/tools/github/resolver.ts`;
`src/tools/github/index.ts`; `src/app.ts` (wire); `src/tools/github/*.test.ts`.

## 6. Database changes
None. Reuses `Repository` and `Integration` (Milestone 4).

## 7. Backend
`GitHubResolver(prisma, secretBox)` loads the integration + repository and derives `owner/repo` from
the repo URL. Each tool handler calls the resolver with `ctx.projectId`, then the injected
`GitHubToolClient`. The M9 executor supplies validation, permission intersection, timeout, retry
(idempotent only), and tracing unchanged. `openPR`/`comment` set `idempotent: false, maxRetries: 0`.

## 8. Frontend
None (tool results appear in the Timeline inspector, M23).

## 9. AI
None. Roles gain `github:read`/`github:pr` scopes and call these via the M9 seam once orchestration
lands (M14/M21 DevOps + PR flow).

## 10. Acceptance criteria
- [ ] Discovery lists `github.readRepo/openPR/comment` with the right `github:*` permissions.
- [ ] `github.readRepo` returns repo metadata; with `path` returns file text.
- [ ] `github.openPR` returns `{number, url}`; `github.comment` returns `{id, url}`.
- [ ] Missing `github:pr` scope → `DENIED`, no GitHub call.
- [ ] No integration/repo for the project → `FAILED` with a safe message.
- [ ] Upstream 4xx/5xx → `FAILED`; token never appears in `tool_calls` or logs.
- [ ] api-gateway M4/M4b tests still pass through the shared re-export shims.

## 11. Manual testing
```bash
TOKEN=$(grep '^INTERNAL_TOKEN' .env | cut -d= -f2)
run(){ curl -sX POST localhost:4100/internal/tools/run -H "x-internal-token: $TOKEN" \
  -H 'content-type: application/json' -d "$1" | jq; }
run '{"runStepId":"<step>","toolName":"github.readRepo","input":{},"permissions":["github:read"]}'
run '{"runStepId":"<step>","toolName":"github.openPR","input":{"title":"x","head":"feat","base":"main","body":"y"},"permissions":["github:pr"]}'
```

## 12. Definition of Done
- [ ] Acceptance criteria met; resolver + tool unit tests green.
- [ ] typecheck + lint clean (shared, api-gateway, mcp-runtime); discovery includes the github tools.

## 13. Rollback
Remove `src/tools/github/` + its registration and `INTEGRATION_ENC_KEY` from mcp-runtime. The shared
`crypto`/`github` modules and shims are inert without a consumer; revert them only if fully undoing.
No schema or contract to revert.
