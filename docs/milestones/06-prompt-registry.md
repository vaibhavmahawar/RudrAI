# Milestone 6 — Prompt Registry

| | |
|---|---|
| **Milestone** | 6 — Prompt Registry |
| **Status** | Implemented |
| **Estimated effort** | 2–3 days |
| **Depends on** | [Milestone 5](05-ai-gateway.md) |
| **Levels referenced** | [5](../db/level-5-database-design.md), [6](../api/level-6-api-contracts.md), [8](../architecture/level-8-ai.md), [11](../architecture/level-11-multi-agent.md), [13](../architecture/level-13-observability.md), [14](../architecture/level-14-testing.md) |

> Prompts are **versioned data, not code** (Level 8 §3). This milestone adds the `prompts` table,
> an append-only CRUD API, and a **deterministic renderer** in `ai-engine` reached over the M5
> internal seam. It is the substrate the AI roles (M14+) read their charters from, and it makes
> "the exact prompt used per step" recordable on the timeline.

---

## 1. Goal
- Add the `Prompt` model (Level 5 §6.7) + `RoleType` enum.
- Public API to **list keys, list versions, read the active version, create a new version, and
  activate a version** — all append-only (edits never mutate a row; they create a new version).
- `ai-engine` **`POST /internal/prompts/render`**: deterministic `{{variable}}` substitution with
  strict missing-variable detection (Level 8 §3 "idempotent to render").
- Gateway **`POST /api/v1/prompts/:key/render`** loads a version and renders it through ai-engine,
  exercising the M5 `X-Internal-Token` seam end-to-end.

## 2. Design decision — global, append-only registry
Level 5 models `prompts` as **global** (no `projectId`/`orgId`) and **append-only by version**
(`@@unique([key, version])`). These are platform **role charters** (`planner.plan`,
`backend.implement`, …), not tenant content. Level 6 §3.5 sketches project-scoped paths
(`/projects/:id/prompts`), but that conflicts with the global model.

**Decision:** keep the model global (per Level 5) and expose **top-level** `/api/v1/prompts`,
gated by authentication (any logged-in user). Audit rows are written with `orgId = null`
(platform action). Per-project prompt overrides are a deliberate later enhancement, not M6.
This is a conscious deviation from Level 6 §3.5, recorded here and reflected in the OpenAPI.

## 3. Functional requirements
- FR-1 `GET /api/v1/prompts` → one row per key: `{ key, roleType, activeVersion, latestVersion, versionCount }`.
- FR-2 `GET /api/v1/prompts/:key/versions` → every version (incl. content), newest first.
- FR-3 `GET /api/v1/prompts/:key` → the **active** version; `404` if the key has none.
- FR-4 `POST /api/v1/prompts` `{ key, roleType?, content }` → creates version `max(version)+1`,
  marks it active, deactivates prior versions of that key (one transaction). `variables` are
  **derived from the content** (`{{name}}` placeholders) so they cannot drift.
- FR-5 `POST /api/v1/prompts/:key/versions/:version/activate` → make an older version active.
- FR-6 `POST /api/v1/prompts/:key/render` `{ variables, version? }` → `{ key, version, rendered }`
  via ai-engine; missing variables → `422` with the missing names.
- FR-7 `POST /internal/prompts/render` (ai-engine, token-guarded) `{ content, variables }` →
  `{ rendered }`; unknown placeholder with no value → `422 { missing: [...] }`.
- FR-8 Web: a `/prompts` page to browse keys/versions, create a version, and preview a render.

## 4. Non-functional requirements
- **Append-only:** no `PATCH`/`DELETE` on a version; history is immutable (Level 5 §10).
- **Deterministic render:** same `(content, variables)` → same string (enables cache + eval).
- **No secrets/PII in templates** (authoring rule, Level 8 §3) — only variables.
- **Auth:** all routes require a session; mutations require CSRF. Render maps ai-engine `422`
  (missing vars) vs `502` (unreachable) distinctly.

## 5. Files to create / change
**db:** `packages/db/schema.prisma` (`RoleType`, `Prompt`), new migration `…_prompts`.
**events:** `prompt.version_created`, `prompt.activated`.
**api-gateway:** `modules/prompts/{schema,repository,service,controller,routes}.ts`; register in
`app.ts`; extend `lib/ai-engine.client.ts` with `renderPrompt()`.
**ai-engine:** `app/prompts/render.py` (extract + render), `app/api/prompts.py` (router),
`main.py` (mount).
**contracts:** `openapi.public.yaml` (prompt paths), `openapi.internal.yaml` (`/prompts/render`).
**web:** `api/prompts.ts` hooks, `pages/prompts/PromptsPage.tsx`, route + nav link.
**seed:** upsert the Level 11 role keys at v1 (idempotent).
**tests:** pytest `test_render.py`; gateway `prompts.service.test.ts` + `prompts.integration.test.ts`
(fake `aiEngine`); `ai-engine.client` render test.

## 6. Database changes
```prisma
enum RoleType { PLANNER ARCHITECT BACKEND FRONTEND QA SECURITY DOCS DEVOPS }

model Prompt {
  id        String    @id @default(cuid())
  key       String
  version   Int
  roleType  RoleType?
  content   String
  variables Json?
  isActive  Boolean   @default(true)
  createdAt DateTime  @default(now())
  @@unique([key, version])
  @@index([key])
}
```
No `updatedAt`/`deletedAt`: rows are immutable (Level 5 §10). This intentionally differs from the
general "always add updatedAt" convention because the table is append-only.

## 7. Backend
`api-gateway` owns the registry (Postgres). Creating a version and activating one run in a
`$transaction` so exactly one version per key is active. Rendering is delegated to ai-engine via
`AiEngineClient.renderPrompt` (the render is a pure function of content+variables). ai-engine stays
DB-free this milestone — the gateway passes the template content in the request.

## 8. Frontend
`/prompts`: left list of keys → selected key shows active version + version history; a "New
version" editor (key, role, content) and a "Render preview" (variables as `key=value` lines) that
calls the render endpoint and shows the output or the missing-variable error.

## 9. AI
`app/prompts/render.py`: `extract_variables(content)` and `render(content, variables)` using the
`{{ name }}` grammar; strict on missing values. `app/api/prompts.py` mounts the token-guarded
router. Unit-tested for determinism (Level 14).

## 10. Acceptance criteria
- [ ] Create key `demo.greet` with content `Hello {{name}}` → version 1, active, `variables:["name"]`.
- [ ] Create it again → version 2 active, version 1 inactive; `/versions` shows both.
- [ ] Activate version 1 → `GET /prompts/demo.greet` returns v1.
- [ ] Render with `{name:"Ada"}` → `"Hello Ada"`; render with `{}` → `422` listing `name`.
- [ ] `/internal/prompts/render` requires `X-Internal-Token`.
- [ ] All routes require a session; unauthenticated → `401`.

## 11. Definition of Done
- [ ] Acceptance criteria met; pytest (render) + gateway unit/integration + client test green.
- [ ] ruff + mypy clean (ai-engine); typecheck + lint clean (TS); migration applies.
- [ ] OpenAPI (public + internal) updated; role keys seeded.

## 12. Rollback
Drop the `prompts` table + `RoleType` (down migration); remove the module, router, and UI. No other
table references `prompts` yet (Agent/RunStep FKs arrive in later milestones).
