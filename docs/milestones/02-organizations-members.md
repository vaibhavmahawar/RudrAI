# Milestone 2 — Organizations & Members

| | |
|---|---|
| **Milestone** | 2 — Organizations & Members |
| **Status** | Implemented |
| **Estimated effort** | 2–3 days |
| **Depends on** | [Milestone 1](01-authentication.md) |
| **Levels referenced** | [5](../db/level-5-database-design.md), [6](../api/level-6-api-contracts.md), [7](../frontend/level-7-frontend.md), [13](../architecture/level-13-observability.md), [14](../architecture/level-14-testing.md) |

> Turn the single OWNER created at registration into a real multi-user organization: list
> orgs, manage members and their roles. This is the authorization backbone every later
> resource is scoped by.

---

## 1. Goal
Implement organization read/update and full membership management in `api-gateway`
(Level 6 §3.2): list my orgs, get/update an org, list members, add an existing user by email,
change a member's role, remove a member — all gated by `MembershipRole` (OWNER/ADMIN/MEMBER)
and audited. Add a minimal Members UI.

## 2. Functional requirements
- FR-1 `GET /orgs` — orgs the current user belongs to.
- FR-2 `GET /orgs/:orgId` / `PATCH /orgs/:orgId` — read / rename (ADMIN+).
- FR-3 `GET /orgs/:orgId/members` — list members with roles.
- FR-4 `POST /orgs/:orgId/members` — add an **existing** user by email as MEMBER (ADMIN+).
- FR-5 `PATCH /orgs/:orgId/members/:userId` — change role (ADMIN+; cannot demote the last OWNER).
- FR-6 `DELETE /orgs/:orgId/members/:userId` — remove member (ADMIN+; cannot remove last OWNER).
- FR-7 Web: an Org Members screen (list, add, change role, remove) under Settings.

> **Scope note:** email-invite flow for *non-existing* users (pending invitations) is deferred
> to a later milestone (needs an `invitations` table not in Level 5 v1). M2 adds existing users.

## 3. Non-functional requirements
- **Security (authz):** every endpoint checks the caller's membership + role for the target
  org; cross-org access → `403 CROSS_TENANT`. Role checks in the service layer, not routes only.
- **Integrity:** an org must always retain ≥1 OWNER (guard on demote/remove → `409 CONFLICT`).
- **Observability:** audit `org.updated`, `member.added`, `member.role_changed`,
  `member.removed` (Level 13 §4).
- **Validation:** `422` on bad role enum / malformed email.

## 4. Folder changes
`apps/api-gateway/src/modules/organizations/` (five-file contract);
`apps/web/src/features/members/`, `apps/web/src/pages/settings/OrgMembersSection.tsx`,
`apps/web/src/api/orgs.ts`.

## 5. Files to create
- Backend: `organizations.routes.ts`, `.controller.ts`, `.service.ts`, `.repository.ts`,
  `.schema.ts`; `lib/authorize.ts` (reusable role-guard helper).
- Frontend: `api/orgs.ts` (`useMyOrgs`, `useOrg`, `useMembers`, `useAddMember`,
  `useChangeRole`, `useRemoveMember`), `features/members/*`, the settings section.
- Contracts: add `/orgs*` paths + schemas to `openapi.public.yaml`.
- Tests: `organizations.service.test.ts`, `organizations.integration.test.ts`.

## 6. Database changes
None — `organizations` and `memberships` exist from Milestone 0 (Level 5 §8). No new tables.

## 7. Backend
`organizations.routes → controller → service → repository`:
- **authorize helper:** `assertRole(userId, orgId, minRole)` → loads membership, throws
  `403` if absent or below `minRole`. Used by every controller.
- **last-OWNER guard** in `service.changeRole` / `service.removeMember`: count OWNERs; block if
  the action would drop it to zero → `409`.
- **addMember:** look up user by email; if not found → `404 USER_NOT_FOUND` (invites deferred);
  if already a member → `409 ALREADY_EXISTS`; else create membership + audit.
- All list endpoints scope by the caller's memberships (never return foreign orgs).

## 8. Frontend
- Settings → Members section: table (name/email/role), add-by-email input, per-row role select
  + remove (disabled for the last OWNER), using the `orgs` React Query hooks with precise
  invalidation on mutation.
- Errors mapped from Level 6 `code`s (e.g. last-owner `409` → clear inline message).

## 9. AI
None.

## 10. Acceptance criteria
- [ ] `GET /orgs` returns only the caller's orgs; a user cannot read an org they're not in (`403`).
- [ ] Non-ADMIN member cannot update the org or manage members (`403`).
- [ ] Adding an existing user by email creates a MEMBER; unknown email → `404`; duplicate → `409`.
- [ ] Role change works; demoting/removing the last OWNER is blocked (`409`).
- [ ] Audit rows written for all mutations.
- [ ] Members UI reflects changes without a full reload (cache invalidation correct).

## 11. Manual testing
1. Register user A (OWNER of org). Register user B separately.
2. As A, add B by email → B appears as MEMBER; verify DB membership.
3. As A, promote B to ADMIN; as B, rename the org (should now succeed).
4. As B (ADMIN), try to demote A (the last OWNER) → blocked `409`.
5. As A, try reading B's separate org via API → `403`.
6. Check `audit_logs` for member/org events.

## 12. Coding-agent prompt
> **Task:** Implement Milestone 2 (Organizations & Members) in `apps/api-gateway` + `apps/web`
> per `docs/api/level-6-api-contracts.md` §3.2, using the Level 4 five-file module contract.
> **Rules:** enforce `MembershipRole` in a reusable `authorize` service helper (not just in
> routes); every query is org-scoped from the session — never trust a client `orgId` for
> access; guarantee an org always keeps ≥1 OWNER (block otherwise with `409`); emit `audit_logs`
> per Level 13 §4; validation errors as `422`. **Create:** the `organizations` module, the
> `authorize` helper, the `/orgs*` OpenAPI paths, and the web Members section + `orgs` React
> Query hooks. **Tests:** unit (authorize helper, last-owner guard), integration (all endpoints
> against real Postgres via testcontainers incl. cross-tenant `403`, unknown-email `404`,
> duplicate `409`, last-owner `409`). **Out of scope:** email invitations for non-existing
> users (deferred — do NOT add an invitations table), SSO. **Expected output:** acceptance
> criteria pass; DoD green.

## 13. Definition of Done (checklist)
- [ ] Acceptance criteria met
- [ ] Unit + integration tests green incl. authz negative cases
- [ ] Lint + type-check + contract-drift pass
- [ ] Audit events verified
- [ ] Docs updated (this milestone; `openapi.public.yaml`)

## 14. Rollback / migration notes
No schema changes → rollback is code-only (remove the module + UI). No data migration; existing
memberships are untouched.
