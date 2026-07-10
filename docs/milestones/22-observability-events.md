# Milestone 22 — Observability & Events

| | |
|---|---|
| **Milestone** | 22 — Observability & Events |
| **Status** | Implemented |
| **Estimated effort** | 2 days |
| **Depends on** | [7](07-conversation-engine.md) |
| **Levels referenced** | [13](../architecture/level-13-events.md §1–2) |

> The append-only event store already backs the run SSE timeline. M22 makes it a first-class,
> **project-scoped Activity Feed**: a canonical event catalog (labels/category/severity) shared by
> producers and UI, a keyset-paginated list API, and a web Activity page with a type filter.

---

## 1. Goal
- **Event catalog wiring:** one source of truth (`@rudra/events` `EVENT_CATALOG`) mapping every
  `EventType` to a display label, category, and severity — consumed by the Activity UI.
- **Activity feed API:** `GET /api/v1/projects/:projectId/events` — membership-scoped, newest-first,
  keyset-paginated by event id (aligns with the SSE Last-Event-ID), with optional `type`/`runId`
  filters.
- **Activity feed UI:** a project `Activity` tab listing events with severity dots, a type filter,
  "Load more" pagination, and deep links to the run timeline.

## 2. Design decisions
- **D1 — Read-only over the existing store.** No new writes. Events are already emitted by
  runs.service (gateway) and mcp-runtime (tool tracing). M22 only *exposes* them, exactly like the
  read-only tool-call trace route (M9).
- **D2 — Keyset pagination on `Event.id` (BigInt), not offset.** Descending id is stable under
  concurrent inserts and matches the SSE `Last-Event-ID`. `nextCursor` is the last id seen; the repo
  fetches `limit + 1` to detect more. Uses the existing `@@index([projectId, createdAt])` / id order.
- **D3 — Catalog lives in `@rudra/events`.** The gateway is canonical for the `type` strings (the
  query enum is derived from `EventType`). The web app mirrors the display metadata locally to avoid
  a build-time coupling to the shared package; the strings remain the contract.
- **D4 — Membership-scoped like runs.** `MembershipRole.MEMBER` via `assertRole` on the project's
  org. No new permission enum.
- **D5 — REST, not a new SSE stream.** Project-level live streaming is deferred to the Timeline UI
  (M23); the feed refetches via React Query. Run-scoped live updates already exist via `useRunStream`.

## 3. Functional requirements
- FR-1 `GET /projects/:projectId/events` returns `{ events, nextCursor }`, newest-first.
- FR-2 `type` filter restricts to a single `EventType`; `runId` filter restricts to one run.
- FR-3 `limit` (1–100, default 50) + `cursor` (last id) drive keyset pagination; `nextCursor` is
  null when exhausted.
- FR-4 Non-members get `CROSS_TENANT`; unknown project gets `NOT_FOUND`.
- FR-5 `Event.id` (BigInt) is serialized as a string in the DTO.
- FR-6 The Activity page renders label + severity from the catalog, filters by type, paginates, and
  links events with a `runId` to the run timeline.

## 4. Non-functional requirements
- Offline unit tests with a fake repo/prisma (no DB). Web typecheck + lint clean.
- No change to SSE, run execution, or the event schema.

## 5. Files to create / change
**shared:** `packages/events/src/index.ts` (`EVENT_CATALOG`, `EventCategory`, `EventSeverity`,
`EventMeta`).
**gateway:** `src/modules/events/{events.schema,events.repository,events.service,events.controller,
events.routes}.ts`; register in `src/app.ts`. tests: `events.service.test.ts`.
**contract:** `openapi.public.yaml` (`/projects/{projectId}/events` + `Event`, `EventFeed`,
`EventType`, `ActorType` schemas).
**web:** `src/api/events.ts` (`useEvents`, local catalog), `src/api/types.ts` (`ActivityEvent`,
`EventFeed`), `src/pages/project/ActivityPage.tsx`, route in `App.tsx`, feed styles in `styles.css`.
**docs:** this file + roadmap.

## 6. Database changes
None. Reuses the `Event` model and its `projectId`/id indexes.

## 7. Backend
`EventsService.listForProject` authorizes (project → org → MEMBER), then keyset-paginates via
`EventsRepository.listByProject`. DTO serializes `id` as string.

## 8. Frontend
`ActivityPage` uses `useEvents` (React Query `useInfiniteQuery`), a type `<select>` from the catalog,
severity dots, and "Load more". Events with a `runId` link to `../runs/:runId`.

## 9. AI
None.

## 10. Acceptance criteria
- [x] List endpoint returns newest-first events, keyset-paginated, filterable by type/run.
- [x] Non-member blocked; unknown project 404s; BigInt id serialized as string.
- [x] Activity tab renders the feed with labels/severity and links to runs.

## 11. Manual testing
```bash
curl -s 'localhost:4000/api/v1/projects/<pid>/events?limit=20&type=RunStarted' \
  -H 'cookie: ...' | jq
# then open /projects/<pid>/activity in the web app
```

## 12. Definition of Done
- [x] Gateway lint + typecheck + unit tests green (incl. `events.service.test.ts`).
- [x] Web typecheck + lint green; OpenAPI parses.
- [x] Roadmap updated.

## 13. Rollback
Remove the `events` module + route registration, the catalog export, and the Activity page (restore
the `ComingSoon` stub).
