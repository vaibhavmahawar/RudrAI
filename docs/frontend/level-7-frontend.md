# Level 7 — Frontend

| | |
|---|---|
| **Product** | Rudra AI — *Autonomous Engineering Platform* |
| **Document** | Level 7 — Frontend |
| **Status** | Draft |
| **Version** | 0.1 |
| **Last updated** | 2026-07-01 |
| **Depends on** | [Level 3](../architecture/level-3-tech-stack.md), [Level 4](../architecture/level-4-folder-structure.md), [Level 6](../api/level-6-api-contracts.md) |
| **Consumed by** | [Level 12 — UI](level-12-ui.md); every frontend milestone |

> **Purpose.** Define the `web` SPA at the engineering level: pages and their routes, the
> component hierarchy, the data-fetching + state strategy, the streaming client, and the
> conventions that make frontend milestones mechanical. Pixel-level screen layouts are
> **Level 12**; this Level is the architecture that Level 12 renders into.

---

## 1. Resolved decisions

| Q | Decision | Rationale |
|---|---|---|
| **API1 / A3** — SSE vs WebSocket for live runs | **SSE** (`EventSource`) | Streams are **server→client only** (tokens, step updates). SSE is simpler, auto-reconnects, works over HTTP/2, and matches the Level 6 contract. WebSocket's bidirectionality is unneeded; user actions go through normal REST. Revisit only if we add client→server realtime (e.g. collaborative editing). |
| **T3 / F2** — UI library | **Tailwind CSS + shadcn/ui (Radix primitives)** | Accessible primitives, unstyled+composable, no heavy runtime, code lives in-repo (`packages/ui`) so it's fully ownable — good for a portfolio and honors "self-contained." |

## 2. Stack (from Level 3 §7)

React 18/19 · Vite · TypeScript (strict) · React Router · **@tanstack/react-query** (server
state) · **zustand** (UI-only client state) · Tailwind + shadcn/ui · native `EventSource`
(SSE) · Vitest + React Testing Library (Playwright e2e in Level 14). API types are
**generated** from `packages/api-contracts` — never hand-written.

## 3. State strategy (the core rule)

Three kinds of state, three homes — mixing them is the most common frontend mess, so it is
prohibited:

| Kind | Home | Examples |
|---|---|---|
| **Server state** | React Query (cache, refetch, mutations) | projects, runs, steps, events, search results |
| **Streaming state** | a dedicated SSE hook feeding React Query cache | live tokens, `step.finished` updates |
| **UI/client state** | zustand (or local `useState`) | modal open, selected timeline node, sidebar collapsed, theme |

**Rule:** server data is **never** copied into zustand. The SSE hook *updates the React Query
cache* (e.g. appends tokens, invalidates `run` on `run.finished`) so the UI has one source of
truth per run.

## 4. Routing map

```text
/                         → redirect to /dashboard (if authed) or /login
/login                    → LoginPage            (public)
/register                 → RegisterPage         (public)
── AppShell (authed, sidebar + topbar) ──
/dashboard                → DashboardPage
/projects                 → ProjectsListPage
/projects/:projectId      → ProjectLayout (tabbed)
   ├─ /overview           → ProjectOverviewPage
   ├─ /roles              → RolesPage            (Engineering Roles config)
   ├─ /runs               → RunsListPage
   ├─ /runs/:runId        → RunTimelinePage      ⭐ Engineering Timeline
   ├─ /knowledge-graph    → KnowledgeGraphPage
   ├─ /evaluation         → EvaluationPage
   ├─ /activity           → ActivityPage         (events feed)
   ├─ /approvals          → ApprovalsPage
   └─ /settings           → ProjectSettingsPage  (repos, integrations)
/settings                 → AccountSettingsPage
*                         → NotFoundPage
```

Route guards: unauthenticated users hitting authed routes → `/login` (based on
`GET /auth/me`). Project routes verify membership; `403` → a friendly "no access" state.

## 5. Page inventory

| Page | Route | Primary data (Level 6) | Purpose |
|---|---|---|---|
| LoginPage / RegisterPage | `/login`,`/register` | `auth/*` | Auth entry |
| DashboardPage | `/dashboard` | recent runs, pending approvals, activity | Landing overview |
| ProjectsListPage | `/projects` | `GET /orgs/:id/projects` | Pick/create a project |
| ProjectOverviewPage | `…/overview` | project + repos summary | Project home |
| RolesPage | `…/roles` | `agents`, `prompts` | View/configure the 8 Engineering Roles |
| RunsListPage | `…/runs` | `GET …/runs` | History of runs; start a new run |
| **RunTimelinePage** | `…/runs/:runId` | `runs/:id`, `/steps`, SSE `/stream` | ⭐ The Engineering Timeline + node inspector |
| KnowledgeGraphPage | `…/knowledge-graph` | `graph/search` | Explore the code graph (Level 10) |
| EvaluationPage | `…/evaluation` | `eval-suites`, `evaluations` | Suites + results |
| ActivityPage | `…/activity` | `GET …/events` | Raw observability feed |
| ApprovalsPage | `…/approvals` | `approvals?status=PENDING` | Reviewer queue + decide |
| ProjectSettingsPage | `…/settings` | repos, integrations | Repos, tokens, danger zone |
| AccountSettingsPage | `/settings` | `auth/me` | Profile, sessions, theme |

## 6. The signature screen — RunTimelinePage (component tree)

This is the demo screen; its structure is specified here and drawn in Level 12.

```text
RunTimelinePage
├── RunHeader                 // requirement, status badge, total cost, cancel button
├── EngineeringTimeline       // the clickable requirement→PR chain
│   └── TimelineNode[]        // one per run_step; shows role icon, title, status, latency
│       └── (selected) → sets uiStore.selectedStepId
├── NodeInspector             // right panel; opens for selectedStepId
│   ├── PromptTab             // exact prompt key@version + rendered content
│   ├── ToolCallsTab          // tool_calls: name, input/output, status, latency
│   ├── FilesChangedTab       // diffs derived from fs.* tool calls
│   ├── ReasoningTab          // reasoningSummary
│   └── MetricsTab            // cost, latency, evaluation score
├── LiveConsole               // streamed tokens (SSE) for the active step
└── ApprovalBar               // appears on `approval.required`; Approve / Reject + comment
```

Data flow: `RunTimelinePage` loads `GET /runs/:id` + `/steps` (React Query), then opens the
SSE stream via `useRunStream(runId)`. Stream events mutate the React Query caches
(`token`→append to LiveConsole; `step.finished`→update that node; `run.finished`→invalidate
run). `NodeInspector` reads `GET /runs/:id/steps/:stepId` on demand and caches it.

## 7. Component layering (normative)

Same downward-dependency discipline as the backend (Level 4):

```
pages → features → { hooks, api, components(ui) }
components (packages/ui) : presentational only, no data fetching
features                 : own their hooks + api calls + local composition
api layer                : generated client + React Query hooks (useProjects, useRun, …)
```

- `components` in `packages/ui` (Button, Card, Dialog, Tabs, Badge, DiffViewer, …) are dumb
  and reusable; they never call the API.
- `features/*` (timeline, chat, roles, graph, evaluation) own domain logic and compose ui
  components.
- Every server interaction goes through an `api/` React Query hook — components never `fetch`.

## 8. Data-fetching conventions

- **Query keys** are structured arrays: `['runs', projectId]`, `['run', runId]`,
  `['step', stepId]` — so invalidation is precise.
- **Mutations** (`startRun`, `decideApproval`) use `useMutation` + targeted
  `invalidateQueries`; optimistic updates only where safe (e.g. approval status).
- **Errors:** a shared `onError` maps the Level 6 error `code` → toast/inline message; `401`
  triggers a redirect to login; `403` renders a no-access state.
- **Loading:** skeletons from `packages/ui`; Suspense boundaries per route.

## 9. Streaming client — `useRunStream`

```text
useRunStream(runId):
  - opens EventSource('/api/v1/runs/{runId}/stream')  (cookie auth flows automatically)
  - handlers per named event (Level 6 §5): step.started, token, tool.called,
    step.finished, approval.required, run.finished, error
  - writes into React Query caches; exposes { connected, liveTokens, lastError }
  - reconnect: EventSource auto-reconnects; on reconnect, refetch /steps to backfill
    anything missed (Redis pub/sub is best-effort — durable truth is Postgres)
  - cleanup: closes the stream on unmount / run terminal state
```

## 10. Cross-cutting UX

- **Auth bootstrap:** `App` calls `GET /auth/me`; result seeds an `authStore` (zustand) used
  by route guards; `me` is also a React Query source of truth.
- **CSRF:** a small interceptor attaches `X-CSRF-Token` to mutating requests (token from
  `/auth/csrf`).
- **Theme:** light/dark via Tailwind + a `themeStore`; persisted to `localStorage`.
- **Accessibility:** shadcn/Radix primitives give focus management + ARIA; color-contrast and
  keyboard nav are acceptance criteria (Level 12/14). The Security/QA roles' own a11y checks
  are product features, but the app itself must also be accessible.
- **Empty/again states:** every list page defines empty, loading, error, and success states.

## 11. Build & quality

- Vite dev server proxies `/api` → `api-gateway` in development.
- ESLint (incl. import-boundary rule: no cross-app imports), Prettier, `tsc --noEmit` in CI.
- Bundle: route-level code-splitting (`React.lazy`) so the heavy Timeline/Graph pages don't
  bloat first load.

## 12. Open questions

| # | Question | Resolved in |
|---|---|---|
| FE1 | Graph visualization lib (Cytoscape.js vs react-flow vs sigma.js)? | Level 10/12 |
| FE2 | Diff rendering lib for FilesChangedTab (react-diff-view vs monaco diff)? | Level 12 |
| FE3 | i18n at v1, or English-only? | later (post-v1) |

## 13. Changelog

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-07-01 | Initial draft: resolved SSE + UI-library decisions; state strategy; routing map; page inventory; RunTimelinePage component tree; layering + data-fetching conventions; `useRunStream`; cross-cutting UX; build/quality. |
