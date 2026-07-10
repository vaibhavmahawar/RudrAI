# Level 12 — UI (Screens)

| | |
|---|---|
| **Product** | Rudra AI — *Autonomous Engineering Platform* |
| **Document** | Level 12 — UI |
| **Status** | Draft |
| **Version** | 0.1 |
| **Last updated** | 2026-07-01 |
| **Depends on** | [Level 7 — Frontend](level-7-frontend.md), [Level 6](../api/level-6-api-contracts.md), [Level 11](../architecture/level-11-multi-agent.md) |
| **Consumed by** | Frontend milestones |

> **Purpose.** Draw every screen. Level 7 defined the frontend architecture; Level 12 is the
> visual/interaction spec — layouts (as ASCII wireframes), the components on each, and the key
> interactions. Diffs from these wireframes during build are fine as long as the information
> architecture holds.

---

## 1. App shell

```
+---------------------------------------------------------------+
| Rudra AI   [project ▾]                     🔔  ⚙  ◐  (avatar) | topbar
+----------+----------------------------------------------------+
| ☰        |                                                    |
| Dashboard|                                                    |
| Projects |                  <route content>                   |
| Roles    |                                                    |
| Runs     |                                                    |
| Graph    |                                                    |
| Eval     |                                                    |
| Activity |                                                    |
| Approvals|                                                    |
| Settings |                                                    |
+----------+----------------------------------------------------+
```
Sidebar collapses (`uiStore`); topbar has project switcher, notifications (pending approvals),
theme toggle (◐), account menu.

## 2. Dashboard

```
+---------------------------------------------------------------+
| Dashboard                                                     |
+----------------------+----------------------+-----------------+
| Active Runs      [3] | Pending Approvals [2]| Cost (7d)  $4.12|
+----------------------+----------------------+-----------------+
| Recent Runs                                                   |
|  ▸ Notification service     COMPLETED   $0.14   2m ago        |
|  ▸ Add OAuth login          AWAITING_APPROVAL  $0.22  5m ago  |
|  ▸ Refactor payments        RUNNING ▪▪▫▫  $0.05  now          |
+---------------------------------------------------------------+
| Activity stream (live)                                        |
|  10:02  ToolCalled  fs.write  apps/api/...                    |
|  10:02  ModelReturned  BACKEND  824 tok                       |
+---------------------------------------------------------------+
```

## 3. ⭐ Run Timeline (the signature screen)

```
+---------------------------------------------------------------+
| ← Runs / Notification service          status: RUNNING  $0.11 |
+---------------------------------------------------------------+
|  TIMELINE                          |  NODE INSPECTOR          |
|                                    |  [Backend] Backend Code  |
|  ● Requirement Received            |  status: SUCCEEDED       |
|  │                                 |  ┌ Prompt | Tools |Files │|
|  ● 🧭 Plan Generated      ✓ 0.4s   |  │ Reasoning | Metrics  │|
|  │                                 |  ├──────────────────────┤|
|  ● 🧠 Architecture        ✓ 2.1s   |  | prompt: backend.     ||
|  │                                 |  |   implement @ v4     ||
|  ● 👨‍💻 Backend Code   ▪▪▪ running   |  | tools: fs.write ×3   ||
|  │                          [click]|  | files: routes.ts +   ||
|  ○ 🧪 Tests                         |  | cost: $0.014  8.1s   ||
|  ○ 🔐 Security                      |  | eval: 0.92 ✓         ||
|  ○ 📖 Docs                          |  └──────────────────────┘|
|  ○ 🧍 Human Approval                |                          |
|  ○ 🚀 Pull Request                  |  LIVE CONSOLE            |
|                                    |  > writing routes.ts...  |
+------------------------------------+--------------------------+
| [ Cancel Run ]                                                |
+---------------------------------------------------------------+
```
- Nodes: `●` done, `▪▪▪` running (animated), `○` pending, `✗` failed. Click → inspector.
- Inspector tabs = Level 7 `NodeInspector` (Prompt/Tools/Files/Reasoning/Metrics).
- On `approval.required`, an **ApprovalBar** replaces Cancel:
  `[ Approve ]  [ Reject ]  [comment…]`.

## 4. Roles (Engineering Roles config)

```
+---------------------------------------------------------------+
| Engineering Roles                                    [+ Role] |
+---------------------------------------------------------------+
| 🧭 Planner    model: claude-…  enabled ✅   KPIs ▸            |
| 🧠 Architect  model: gpt-…     enabled ✅   KPIs ▸            |
| 👨‍💻 Backend   model: claude-…  enabled ✅   tools: fs.* graph  |
| 🎨 Frontend   ...                                             |
+---------------------------------------------------------------+
| (row expanded)                                                |
|   System Prompt: backend.implement @ v4  [view] [new version] |
|   Tools (allowlist): [fs.read][fs.write][fs.search][graph]    |
|   Permissions: fs:read fs:write graph:read                    |
|   Temperature: 0.2     Max retries: 2                         |
|   KPIs: eval pass 0.9 · tests pass 0.86 · rework 8%           |
+---------------------------------------------------------------+
```

## 5. Knowledge Graph

```
+---------------------------------------------------------------+
| Knowledge Graph      [search node…]   layout: [force ▾]       |
+-------------------------------------------+-------------------+
|                                           | Selected: Function|
|        (Cytoscape.js canvas)              |  createUser()     |
|     File──DEFINES──►Function──CALLS──►…    |  file: users.ts   |
|                     │EXPOSES              |  callers: 3       |
|                     ▼                     |  callees: 5       |
|                    API                    |  [blast radius]   |
+-------------------------------------------+-------------------+
```
Node click → detail panel + actions (callers, callees, blast radius → highlights subgraph).

## 6. Evaluation

```
+---------------------------------------------------------------+
| Evaluation                                    [+ Suite]       |
+---------------------------------------------------------------+
| Suites:  backend-quality ·  security-baseline ·  docs-coverage|
+---------------------------------------------------------------+
| Results (run: Notification service)                           |
|  step            suite             score   pass                |
|  Backend Code    backend-quality   0.92    ✓                  |
|  Security        security-baseline 1.00    ✓                  |
|  Docs            docs-coverage      0.70    ✗ (missing 2 docs) |
+---------------------------------------------------------------+
```

## 7. Approvals (reviewer queue)

```
+---------------------------------------------------------------+
| Approvals · Pending (2)                                       |
+---------------------------------------------------------------+
|  Notification service → PR ready                              |
|   files: 6 changed   evals: 3/3 ✓   cost: $0.14              |
|   [ Review Timeline ]   [ Approve ]   [ Reject ]              |
+---------------------------------------------------------------+
```

## 8. Activity (raw events)

```
+---------------------------------------------------------------+
| Activity   filter:[type ▾][run ▾][time ▾]                     |
+---------------------------------------------------------------+
| 10:02:11  ToolResult   fs.write   SUCCEEDED   40ms            |
| 10:02:10  ToolCalled   fs.write   apps/api/...                |
| 10:02:08  ModelReturned BACKEND   824 tok  $0.014             |
| ...                                                (infinite) |
+---------------------------------------------------------------+
```

## 9. Settings

- **Project Settings:** repositories (connect/sync), integrations (GitHub token — redacted),
  danger zone (delete project).
- **Account Settings:** profile, active sessions, theme, password.

## 10. Auth screens

Clean centered card: Login (email/password), Register (email/password/name/org). Inline
validation from Level 6 error `code`s.

## 11. Design system references (Level 7)

Tailwind + shadcn/ui primitives: `Button`, `Card`, `Dialog`, `Tabs`, `Badge`, `Table`,
`Toast`, `Skeleton`, `DiffViewer`, `StatusDot`. Status colors: RUNNING (blue, pulsing),
SUCCEEDED (green), FAILED (red), AWAITING_APPROVAL (amber), PENDING (gray).

## 12. Empty / loading / error states

Every list screen defines all four states (Level 7 §10). Loading = skeletons; empty =
illustration + primary CTA; error = message from error `code` + retry.

## 13. Open questions

| # | Question | Resolved in |
|---|---|---|
| UI1 | Diff viewer: monaco diff vs react-diff-view (FE2)? | frontend milestone |
| UI2 | Mobile/responsive scope at v1 (desktop-first assumed)? | later |

## 14. Changelog

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-07-01 | Initial draft: app shell + wireframes for Dashboard, Run Timeline (signature), Roles, Knowledge Graph, Evaluation, Approvals, Activity, Settings, Auth; design-system references; state conventions. |
