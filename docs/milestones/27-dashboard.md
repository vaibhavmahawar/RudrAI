# Milestone 27 — Dashboard

| | |
|---|---|
| **Milestone** | 27 — Dashboard |
| **Status** | Implemented |
| **Estimated effort** | 2–3 days |
| **Depends on** | [22](22-observability-events.md), [25](25-evaluation.md) |
| **Levels referenced** | [11](../architecture/level-11-roles.md), [13](../architecture/level-13-observability.md), [15](../architecture/level-15-frontend.md) |

> A project **Dashboard** (the Overview tab) that aggregates the data the platform already
> records — runs, cost, per-role activity, tool usage, evaluations, pending approvals — into KPIs.
> One read-only aggregation endpoint; no new tables.

---

## 1. Goal
- Replace the static Overview placeholder with a real dashboard: run throughput + outcome mix, total
  and per-role cost, per-role reliability, top tools, evaluation pass-rate, and the approval backlog.

## 2. Design decisions
- **D1 — Aggregate in the DB, not the client.** A single `GET /projects/:projectId/dashboard`
  runs a handful of Prisma `groupBy`/`aggregate` queries (indexed by `projectId`) and returns a
  compact summary DTO. No per-row data crosses the wire.
- **D2 — Reuse existing signals.** Everything comes from tables that already exist: `Run.status`
  / `Run.totalCost`, `RunStep.roleType`/`status`/`cost`/`latencyMs`, `ToolCall.toolName`/`status`,
  `EvalResult.verdict`/`overallScore`, `Approval.status`. No schema change (satisfies the
  "depends on 22, 25" framing — it reads the streams those milestones produce).
- **D3 — Lives on the Overview tab.** The roadmap's "Dashboard" surface is the natural content for
  the existing Overview tab (currently a hardcoded-zeros placeholder), so no new route/tab is added.
- **D4 — Cost is best-effort.** `totalCost`/`cost` are populated by real providers; with the mock
  provider they're 0. The dashboard renders whatever is recorded (0 is a valid, honest value).
- **D5 — 30-day window for "recent".** A `last30d` run count gives a cheap activity signal without a
  full time-series (a charted trend is a follow-up).

## 3. Functional requirements
- FR-1 Runs: total, counts by status, active (RUNNING/AWAITING_APPROVAL/APPROVED), last-30-day count,
  success rate (COMPLETED / (COMPLETED+FAILED)).
- FR-2 Cost: total across runs + a per-role breakdown (sum of step cost).
- FR-3 Roles: per role — steps, succeeded/failed, avg latency, cost.
- FR-4 Tools: top tools by call count with failure counts.
- FR-5 Evaluations: total, passed/failed/unscored, pass rate, avg overall score.
- FR-6 Approvals: pending count (links to the reviewer queue).
- FR-7 Graceful empty state before any runs exist.

## 4. Non-functional requirements
- Membership-gated (MEMBER) like other project reads. `Decimal` serialized as JSON number; `BigInt`
  never leaks. No new dependencies. Gateway + web checks green.

## 5. Files to create / change
**gateway:** `modules/dashboard/{dashboard.repository,dashboard.service,dashboard.controller,dashboard.routes}.ts`,
`dashboard.service.test.ts`, `app.ts` (register). **web:** `api/types.ts`, `api/dashboard.ts`,
`pages/project/ProjectOverviewPage.tsx` (rewrite), `styles.css`.
**contracts:** `openapi.public.yaml`. **docs:** this file + roadmap.

## 6. Database changes
None.

## 7. Backend
`DashboardRepository` issues grouped aggregates; `DashboardService` enforces membership and folds them
into a `DashboardSummary`. `GET /api/v1/projects/:projectId/dashboard` (session required, read-only).

## 8. Frontend
`useDashboard(projectId)` → the Overview page renders KPI cards + a per-role table + top tools +
evaluation/approval tiles.

## 9. AI
None.

## 10. Acceptance criteria
- [x] Endpoint returns runs/cost/roles/tools/evaluations/approvals aggregates, membership-gated.
- [x] Overview tab renders the KPIs; empty state before any runs.
- [x] Decimal→number, no BigInt leakage.

## 11. Manual testing
Start a run or two (optionally evaluate one), open the project's Overview tab, confirm counts/cost/
role rows/eval pass-rate/pending approvals reflect reality.

## 12. Definition of Done
- [x] Gateway typecheck + lint + unit tests green; web typecheck + lint + build green.
- [x] Roadmap updated.

## 13. Rollback
Restore the static `ProjectOverviewPage` and remove the dashboard module + `api/dashboard.ts`.
