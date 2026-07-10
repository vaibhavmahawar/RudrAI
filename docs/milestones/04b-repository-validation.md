# Milestone 4b — Repository Validation

| | |
|---|---|
| **Milestone** | 4b — Repository Validation (bridge milestone) |
| **Status** | Implemented |
| **Estimated effort** | ~1 day |
| **Depends on** | [Milestone 4](04-repositories-integrations.md) |
| **Levels referenced** | [3](../architecture/level-3-tech-stack.md), [6](../api/level-6-api-contracts.md), [13](../architecture/level-13-observability.md), [14](../architecture/level-14-testing.md) |

> Make the connected repository *real*: use the stored GitHub token to call the GitHub API,
> confirm the repo exists and the token has access, and record the result. This is the first
> time Rudra AI reaches an external system, so it establishes the pattern for **injectable,
> mockable outbound clients** — tests never touch the network.

---

## 1. Goal
Add `POST /repositories/:repositoryId/validate`: resolve the project's GitHub integration token,
call `GET /repos/{owner}/{repo}`, and on success stamp `lastSyncedAt` + refresh `defaultBranch`
(and the numeric `externalId`). All outbound HTTP goes through a `GitHubClient` interface so the
real implementation (fetch) can be swapped for a fake in tests.

## 2. Functional requirements
- FR-1 `POST /repositories/:repositoryId/validate` (any member of the owning org).
- FR-2 Uses the project's `GITHUB` integration token (Milestone 4); none configured → `409`.
- FR-3 GitHub `404`/no-access → `404`; bad token (`401/403`) → `502 UPSTREAM_ERROR`;
  timeout → `504 UPSTREAM_TIMEOUT`.
- FR-4 On success: update `lastSyncedAt`, `defaultBranch`, `externalId`; return the repo + a
  small GitHub summary (`fullName`, `defaultBranch`, `private`).
- FR-5 Web: a **Validate** action per repository row showing last-validated time or the error.

## 3. Non-functional requirements
- **No network in tests:** `GitHubClient` is an interface; the live client is injected at
  `buildApp` and replaced by a fake in every test.
- **Secrets:** the token is decrypted server-side only (reusing `IntegrationsService`), never
  logged or returned; the validate response contains only public repo metadata.
- **Authz/tenancy:** `assertRole(MEMBER)` on the repo's owning org; cross-tenant → `403`.
- **Observability:** audit `repository.validated` (no token in the row).

## 4. Files to create / change
- `apps/api-gateway/src/lib/github.ts` — `GitHubClient`, `HttpGitHubClient`, `GitHubApiError`.
- `repositories.service.ts` (+ `validate`, optional deps), `.controller.ts`, `.routes.ts`,
  `.repository.ts` (`markValidated`).
- `app.ts` (`AppDeps.github`), `server.ts` (inject `HttpGitHubClient`).
- `openapi.public.yaml` (`/repositories/{id}/validate`); `@rudra/events` (`repository.validated`).
- Web: `api/repositories.ts` (`useValidateRepository`), `RepositoriesSection` (button + status).
- Tests: `github.test.ts` (parsing/error mapping is via the fake), `repositories.service.test.ts`
  (validate cases), `repositories.integration.test.ts` (validate with an injected fake client).

## 5. Database changes
None — reuses `repositories.lastSyncedAt/defaultBranch/externalId` from Milestone 4.

## 6. Backend
`GitHubClient.getRepo(owner, repo, token) → { fullName, defaultBranch, private, externalId }`.
`HttpGitHubClient` calls `https://api.github.com/repos/{owner}/{repo}` with a Bearer token, an
`AbortController` timeout, and maps non-2xx to `GitHubApiError(status)`. The service maps those to
canonical errors (§2) and never leaks the token.

## 7. Frontend
Each repo row gains a **Validate** button; on success shows "validated ✓ · <branch>"; on failure
shows the mapped error message inline.

## 8. Acceptance criteria
- [ ] Validate with a good token + existing repo → `200`, `lastSyncedAt` set, branch refreshed.
- [ ] No integration token → `409`; unknown repo → `404`; bad token → `502`.
- [ ] Cross-tenant validate → `403`; audit row written (token-free).
- [ ] All tests run offline (GitHub client faked).

## 9. Definition of Done
- [ ] Acceptance criteria met; unit + integration green (offline)
- [ ] Lint + type-check pass; OpenAPI updated; audit verified token-free

## 10. Rollback
Code-only: remove the route + client. No schema change.
