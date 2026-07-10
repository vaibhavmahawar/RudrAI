# Milestone 4 — Repositories & Integrations

| | |
|---|---|
| **Milestone** | 4 — Repositories & Integrations |
| **Status** | Implemented |
| **Estimated effort** | 2–3 days |
| **Depends on** | [Milestone 3](03-projects.md) |
| **Levels referenced** | [3](../architecture/level-3-tech-stack.md), [5](../db/level-5-database-design.md), [6](../api/level-6-api-contracts.md), [7](../frontend/level-7-frontend.md), [13](../architecture/level-13-observability.md), [14](../architecture/level-14-testing.md) |

> Give a project a **repository** to work on and store the **credentials** (e.g. a GitHub token)
> needed to reach it — encrypted at rest. This is the data foundation the knowledge graph,
> Git tools, and DevOps role build on later. It is also the platform's first handling of a
> secret, so "never leak the token" is the headline requirement.

---

## 1. Goal
Implement project-scoped **repositories** (connect / list / disconnect) and **integrations**
(provider credentials: set / rotate / remove) in `api-gateway` (Level 6 §3.4), reusing the
Milestone 2 `assertRole` gate. Tokens are **encrypted at rest** (AES-256-GCM, key from env) and
are **never returned** by any API — only a non-sensitive preview (`last4`) and metadata.

## 2. Functional requirements
- FR-1 `GET /projects/:projectId/repositories` — list a project's connected repos.
- FR-2 `POST /projects/:projectId/repositories` — connect a repo (`provider`, `url`,
  `defaultBranch?`); unique per `(projectId, url)`.
- FR-3 `DELETE /repositories/:repositoryId` — disconnect (soft delete), ADMIN+.
- FR-4 `GET /projects/:projectId/integrations` — list configured providers (safe view: provider,
  `last4`, `meta`, timestamps — **no token**).
- FR-5 `PUT /projects/:projectId/integrations/:provider` — set/rotate the token (ADMIN+);
  unique per `(projectId, provider)`.
- FR-6 `DELETE /projects/:projectId/integrations/:provider` — remove credentials (ADMIN+).
- FR-7 Web: a **Repositories** section and a **Integrations** (GitHub token) section in the
  project Settings tab.

> **Scope note:** actually *calling* GitHub (validating the token, cloning, fetching repo
> metadata) and the knowledge-graph sync are **out of scope** here and land in later milestones.
> M4 only models and safely stores the connection + secret.

## 3. Non-functional requirements
- **Security (secrets):** tokens encrypted with AES-256-GCM; key derived from
  `INTEGRATION_ENC_KEY` (SHA-256 → 32 bytes). Plaintext token never persisted, never logged,
  never returned. Responses expose only `last4` + `meta`.
- **Security (authz/tenancy):** every op resolves the project's org and calls `assertRole`;
  cross-org access → `403 CROSS_TENANT`. Writing credentials requires **ADMIN+**.
- **Integrity:** `@@unique([projectId, url])` (repos) and `@@unique([projectId, provider])`
  (integrations); duplicate connect → `409 ALREADY_EXISTS`.
- **Observability:** audit `repository.connected`, `repository.removed`, `integration.set`,
  `integration.removed` (Level 13 §4). Audit rows must not contain the token.
- **Validation:** `422` on malformed URL / empty token.

## 4. Folder changes
`apps/api-gateway/src/lib/secret-box.ts`;
`apps/api-gateway/src/modules/repositories/` and `.../modules/integrations/` (five-file each);
`apps/web/src/api/repositories.ts`, `.../api/integrations.ts`,
`apps/web/src/features/repositories/`, `apps/web/src/features/integrations/`.

## 5. Files to create
- Backend: `secret-box.ts`; `repositories.{routes,controller,service,repository,schema}.ts`;
  `integrations.{routes,controller,service,repository,schema}.ts`.
- Frontend: `api/repositories.ts`, `api/integrations.ts`, `features/repositories/*`,
  `features/integrations/*`.
- Contracts: `/projects/:projectId/repositories`, `/repositories/:id`,
  `/projects/:projectId/integrations`, `/projects/:projectId/integrations/:provider`.
- Tests: `secret-box.test.ts`, `repositories.service.test.ts`, `integrations.service.test.ts`,
  `repositories.integration.test.ts`, `integrations.integration.test.ts`.

## 6. Database changes
Migration `0003_repositories_integrations`: `RepoProvider` enum (`GITHUB`); `repositories`
(Level 5 §6.5) with `@@unique([projectId, url])`; `integrations` (§6.6) with
`@@unique([projectId, provider])` and `encryptedToken String`. Add reverse relations on `Project`.

## 7. Backend
- **secret-box:** `encrypt(plaintext) → base64(iv|tag|ciphertext)`, `decrypt(blob) → plaintext`,
  AES-256-GCM; key = `sha256(INTEGRATION_ENC_KEY)`. Wrong key/tampered blob → throws (never
  returns garbage).
- **repositories.service:** `assertRole(MEMBER)` to connect/list, `assertRole(ADMIN)` to
  disconnect; derive `externalId` (`owner/repo`) from a GitHub URL best-effort; dedupe by url.
- **integrations.service:** `assertRole(ADMIN)` to set/remove, `assertRole(MEMBER)` to list;
  on set → encrypt token, compute `last4`, upsert; **list/get never decrypt for the client**.
  A server-only `getDecryptedToken(projectId, provider)` exists for later milestones (not
  exposed via HTTP).
- Reads exclude soft-deleted repositories.

## 8. Frontend
- Project **Settings** tab gains two sections (below project details):
  - **Repositories:** list (url, branch, provider) + connect form (url, branch) + disconnect
    (ADMIN only, disabled otherwise).
  - **Integrations:** GitHub token — masked input to set/rotate; shows `••••last4` + "updated"
    when present; remove button. Token actions ADMIN-only.
- Token is write-only in the UI: it is sent to the server and never read back.

## 9. AI
None.

## 10. Acceptance criteria
- [ ] Connect a repo → appears in list; duplicate url → `409`; cross-tenant → `403`.
- [ ] Disconnect requires ADMIN; soft-deleted repo disappears from reads.
- [ ] Setting a token stores it **encrypted** (DB value ≠ plaintext); server can decrypt it back.
- [ ] No API response or audit row ever contains the plaintext token; list shows only `last4`.
- [ ] Non-ADMIN cannot set/remove a token (`403`); can still list (safe view).
- [ ] Audit rows for connect/remove/set.

## 11. Manual testing
1. In a project's Settings, connect `https://github.com/acme/api` → shows in the list.
2. Connect the same url again → blocked (`409`).
3. Set a GitHub token → UI shows `••••1234`; inspect `integrations.encryptedToken` in DB → it is
   ciphertext, not the token.
4. As a MEMBER (non-ADMIN), the token set/remove controls are disabled; the API rejects with
   `403`.
5. From another org, request the repo/integration by id via API → `403`.

## 12. Coding-agent prompt
> **Task:** Implement Milestone 4 (Repositories & Integrations) in `apps/api-gateway` + `apps/web`
> per `docs/api/level-6-api-contracts.md` §3.4 and Level 5 §6.5–6.6, using the Level 4 five-file
> module contract. **Rules:** reuse `assertRole` (M2); encrypt tokens with AES-256-GCM
> (`INTEGRATION_ENC_KEY`); **never** return/log/audit the plaintext token — expose only `last4` +
> `meta`; ADMIN+ for credential writes and repo disconnect; dedupe unique constraints → `409`;
> validation → `422`. **Create:** `secret-box.ts`, the `repositories` and `integrations` modules,
> migration `0003_repositories_integrations`, the OpenAPI paths, and the web Settings sections.
> **Tests:** unit (crypto round-trip + tamper, service token-never-leaks, repo dedupe/tenancy),
> integration (connect/list/dedupe/cross-tenant, token set stores ciphertext, list hides token,
> ADMIN-only). **Out of scope:** calling GitHub, cloning, graph sync (later milestones).
> **Expected output:** acceptance criteria pass; DoD green.

## 13. Definition of Done (checklist)
- [ ] Acceptance criteria met
- [ ] Unit + integration tests green incl. secret-never-leaks + authz negatives
- [ ] Lint + type-check + contract-drift pass
- [ ] Migration `0003_repositories_integrations` applies + reverts cleanly
- [ ] Audit events verified (and confirmed token-free)
- [ ] Docs updated (this milestone; `openapi.public.yaml`)

## 14. Rollback / migration notes
`0003_repositories_integrations` down-migration drops both tables + the enum (safe: no dependent
rows exist this early). Reverting code removes both modules + UI. Rotating `INTEGRATION_ENC_KEY`
invalidates all stored tokens (they must be re-entered) — documented as an operational caveat;
key rotation-with-re-encryption is a future enhancement.
