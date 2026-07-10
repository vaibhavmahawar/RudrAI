# Milestone 3 — Projects

| | |
|---|---|
| **Milestone** | 3 — Projects |
| **Status** | Implemented |
| **Estimated effort** | 2–3 days |
| **Depends on** | [Milestone 2](02-organizations-members.md) |
| **Levels referenced** | [4](../architecture/level-4-folder-structure.md), [5](../db/level-5-database-design.md), [6](../api/level-6-api-contracts.md), [7](../frontend/level-7-frontend.md), [12](../frontend/level-12-ui.md), [13](../architecture/level-13-observability.md), [14](../architecture/level-14-testing.md) |

> Projects are the container every AI feature hangs off (repos, agents, runs, memory, graph).
> This milestone delivers project CRUD with tenancy scoping and the core app navigation
> (project switcher + project layout), making the app feel real end-to-end.

---

## 1. Goal
Implement `projects` in `api-gateway` (Level 6 §3.3): list projects in an org, create, get,
update, and soft-delete a project — all org-scoped and role-gated — plus the web
ProjectsListPage, ProjectOverviewPage, the topbar **project switcher**, and the tabbed
`ProjectLayout` shell (Level 7 §4, Level 12 §1).

## 2. Functional requirements
- FR-1 `GET /orgs/:orgId/projects` — list non-deleted projects in the org.
- FR-2 `POST /orgs/:orgId/projects` — create (name → unique slug per org).
- FR-3 `GET /projects/:projectId` — project detail.
- FR-4 `PATCH /projects/:projectId` — rename/description.
- FR-5 `DELETE /projects/:projectId` — **soft delete** (`deletedAt`), ADMIN+.
- FR-6 Web: ProjectsListPage (list + create), project switcher, ProjectLayout with tabs
  (Overview/Roles/Runs/Graph/Eval/Activity/Approvals/Settings — stubs where features aren't
  built yet), ProjectOverviewPage.

## 3. Non-functional requirements
- **Security:** every project op verifies the caller's membership in the owning org
  (`assertRole`, Milestone 2); accessing a project outside your orgs → `403 CROSS_TENANT`;
  soft-deleted projects are invisible to all reads.
- **Integrity:** slug unique per org (`@@unique([orgId, slug])`, Level 5); slug auto-derived +
  de-duplicated on collision.
- **Observability:** audit `project.created`, `project.updated`, `project.deleted` (Level 13).
- **Validation:** name 2–64 chars; `422` otherwise; `409` on slug conflict if client supplies one.

## 4. Folder changes
`apps/api-gateway/src/modules/projects/` (five-file contract);
`apps/web/src/pages/projects/`, `apps/web/src/pages/project/ProjectLayout.tsx` +
`ProjectOverviewPage.tsx`, `apps/web/src/features/project-switcher/`,
`apps/web/src/api/projects.ts`.

## 5. Files to create
- Backend: `projects.routes.ts`, `.controller.ts`, `.service.ts`, `.repository.ts`,
  `.schema.ts`; `lib/slug.ts` (slugify + collision suffix).
- Frontend: `api/projects.ts` (`useProjects`, `useProject`, `useCreateProject`,
  `useUpdateProject`, `useDeleteProject`), `pages/projects/ProjectsListPage.tsx`,
  `pages/project/ProjectLayout.tsx` (tabbed shell + route outlet), `ProjectOverviewPage.tsx`,
  `features/project-switcher/ProjectSwitcher.tsx`.
- Contracts: add `/orgs/:orgId/projects` + `/projects/*` paths to `openapi.public.yaml`.
- Tests: `projects.service.test.ts`, `projects.integration.test.ts`, `projects.e2e.spec.ts`.

## 6. Database changes
Migration `0002_projects`: create `projects` table (Level 5 §8) with `@@unique([orgId, slug])`,
index on `orgId`, `deletedAt` nullable. (Repositories/agents come in later milestones.)

## 7. Backend
`projects.routes → controller → service → repository`:
- **create:** `assertRole(user, orgId, MEMBER)` → slugify name (`lib/slug.ts`), ensure unique
  within org (append `-2`, `-3`… on collision) → insert → audit.
- **list/get:** filter `deletedAt: null` and scope to orgs the user belongs to.
- **update:** `assertRole(MEMBER)`; **delete:** `assertRole(ADMIN)` → set `deletedAt` (soft).
- Repository never returns soft-deleted rows from read methods.

## 8. Frontend
- **ProjectsListPage:** grid/list of projects + "New Project" dialog (name → optimistic create).
- **ProjectSwitcher** (topbar): dropdown of the current org's projects; selecting routes to
  `/projects/:id/overview`.
- **ProjectLayout:** the tabbed shell (Level 12 §1) with a `<Outlet/>`; tabs link to the
  project sub-routes; unbuilt tabs render a "Coming in a later milestone" placeholder.
- **ProjectOverviewPage:** project name/description + summary cards (counts are stubs/zero
  until later milestones populate them).

## 9. AI
None.

## 10. Acceptance criteria
- [ ] Create project → appears in the org's list; slug is unique per org (collision → suffixed).
- [ ] A user cannot list/read/update a project in an org they don't belong to (`403`).
- [ ] Soft-deleted project disappears from all reads but the row persists (`deletedAt` set).
- [ ] Non-ADMIN cannot delete a project (`403`); MEMBER can create/update.
- [ ] Audit rows for create/update/delete.
- [ ] Web: create a project, switch into it via the switcher, see the tabbed layout + overview.

## 11. Manual testing
1. As an org member, create "Payments" → shows in list; create another "Payments" → slug
   becomes `payments-2`.
2. Use the project switcher to enter the project → tabbed layout renders; unbuilt tabs show
   placeholders.
3. Rename + edit description → persists on reload.
4. As a MEMBER (non-ADMIN), attempt delete → blocked; as ADMIN, delete → project vanishes from
   list; confirm `deletedAt` set in DB.
5. From another org's account, request the project by id via API → `403`.

## 12. Coding-agent prompt
> **Task:** Implement Milestone 3 (Projects) in `apps/api-gateway` + `apps/web` per
> `docs/api/level-6-api-contracts.md` §3.3 and the Level 7/12 frontend specs, using the Level 4
> five-file module contract. **Rules:** reuse the `assertRole` authorize helper from Milestone
> 2; all reads are org-scoped from the session and exclude `deletedAt`; slug is unique per org
> (auto-suffix on collision); delete is **soft** (never hard-delete); emit `audit_logs`
> (Level 13); validation → `422`. **Create:** the `projects` module + `lib/slug.ts`, migration
> `0002_projects` (Level 5 §8), the `/projects*` OpenAPI paths, and the web ProjectsListPage,
> ProjectSwitcher, tabbed ProjectLayout (placeholders for unbuilt tabs), and ProjectOverviewPage
> with `projects` React Query hooks. **Tests:** unit (slug collision, soft-delete filter),
> integration (CRUD + cross-tenant `403` + ADMIN-only delete via testcontainers), e2e
> (create → switch → see layout). **Out of scope:** repositories, agents, runs (later
> milestones) — their tabs are placeholders. **Expected output:** acceptance criteria pass;
> DoD green.

## 13. Definition of Done (checklist)
- [ ] Acceptance criteria met
- [ ] Unit + integration + e2e tests green incl. tenancy negatives
- [ ] Lint + type-check + contract-drift pass
- [ ] Migration `0002_projects` applies + reverts cleanly
- [ ] Audit events verified
- [ ] Docs updated (this milestone; `openapi.public.yaml`)

## 14. Rollback / migration notes
`0002_projects` has a down migration (drop table) — safe only if no dependent rows exist yet
(there are none this early). Reverting code removes the module + UI. Because delete is soft,
no project data is ever lost by the feature itself.
