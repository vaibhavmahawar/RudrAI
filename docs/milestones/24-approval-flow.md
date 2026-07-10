# Milestone 24 — Human Approval Flow

| | |
|---|---|
| **Milestone** | 24 — Human Approval Flow |
| **Status** | Implemented |
| **Estimated effort** | 3 days |
| **Depends on** | [14](14-orchestrator-planner.md), [22](22-observability-events.md) |
| **Levels referenced** | [11](../architecture/level-11-multi-agent.md §6), [13](../architecture/level-13-events.md §1) |

> Human-in-the-loop control: a run can pause after planning at a **plan-approval gate**. A reviewer
> approves (the run resumes and builds) or rejects (the run stops), from a project **reviewer queue**.
> Wires the previously catalog-only `ApprovalRequired` / `HumanApproved` / `HumanRejected` events.

---

## 1. Goal
- Add an opt-in approval gate to the run state machine, a durable `Approval` record, reviewer-queue +
  decision APIs, and the web Approvals surface.
- Reuse the existing `RunStatus` values `AWAITING_APPROVAL` / `APPROVED` / `REJECTED`.

## 2. Design decisions
- **D1 — Gate the plan (post-Planner, pre-build).** The gate sits right after the Planner produces
  the plan and before any building role runs. This is the highest-leverage, cheapest checkpoint and,
  crucially, **fully resumable**: at the gate no role step has executed, so the resume state is just
  the plan (snapshotted on the `Approval` row). Mid-run gating (resume from partial progress) is
  deferred.
- **D2 — Opt-in per run (`requireApproval`).** A run only gates when started with
  `requireApproval: true`, so existing flows/tests are unchanged. The reviewer queue is per project.
- **D3 — Resume mirrors the executor.** On approve, the run → `APPROVED`, then execution resumes
  fire-and-forget (single node, like `startRun`). `resumeRun` is guarded (only acts on an `APPROVED`
  run) so a double decision or a concurrent cancel can't double-drive it. Reject → `REJECTED`
  (terminal); no building steps run.
- **D4 — Approval events on the stream.** `ApprovalRequired` / `HumanApproved` / `HumanRejected` are
  durable events mapped to SSE (`approval.required|approved|rejected`), so the live timeline/console
  and the run list react in real time and reconstruct on backfill.
- **D5 — Reviewer = project member.** Any `MEMBER` can decide (consistent with other project
  actions). Tightening to a dedicated reviewer role is a later concern.

## 3. Functional requirements
- FR-1 Starting a run with `requireApproval` runs the Planner, then pauses at `AWAITING_APPROVAL`,
  creates a PENDING `Approval` (plan snapshot), and emits `ApprovalRequired`.
- FR-2 `GET /projects/:projectId/approvals?status=` lists the project's approvals (newest first).
- FR-3 `POST /approvals/:id/decision {decision, reason?}` records the decision (member-scoped);
  APPROVED resumes the run to COMPLETED, REJECTED marks it REJECTED. Emits `HumanApproved`/`HumanRejected`.
- FR-4 Deciding an already-decided approval or a run not `AWAITING_APPROVAL` → `409 CONFLICT`;
  unknown approval → `404`.
- FR-5 A run may be cancelled while `AWAITING_APPROVAL`.
- FR-6 Web: a "require approval" checkbox on run start; an Approvals tab (queue + Approve/Reject with
  optional reason); an awaiting-approval banner on the timeline; approval events in the live console.

## 4. Non-functional requirements
- Offline unit tests (fakes, no DB) cover gate/approve-resume/reject/conflict/list. Gateway + web
  typecheck/lint/build clean. Existing run tests unchanged (gate is opt-in).

## 5. Files to create / change
**db:** `schema.prisma` (`Approval` model, `ApprovalStatus` enum, `Run.approvals`, `User.approvals`);
migration `20260702180000_approvals`.
**gateway:** `runs.schema.ts` (`requireApproval`, decision + query schemas); `runs.repository.ts`
(approval CRUD, `ApprovalWithRun`); `runs.service.ts` (gate in `executeRun`, extracted `executePlan`,
`decideApproval`, `resumeRun`, `listApprovals`, cancel from AWAITING_APPROVAL); `runs.controller.ts`
+ `runs.routes.ts` (approvals routes); `lib/events.ts` (approval SSE mappings). tests:
`runs.service.test.ts`.
**contract:** `openapi.public.yaml` (2 paths + `Approval*` schemas + `requireApproval` + SSE names).
**web:** `api/types.ts`, `api/approvals.ts`, `api/runs.ts` (approval SSE + start flag), `pages/project/
ApprovalsPage.tsx`, `RunsListPage.tsx` (checkbox + status classes), `RunTimelinePage.tsx` (banner),
`App.tsx` (route), `styles.css`. **docs:** this file + roadmap.

## 6. Database changes
New `Approval` table + `ApprovalStatus` enum; back-relations on `Run` and `User`. Migration applies
cleanly on top of existing schema.

## 7. Backend
`executeRun(runId, roleFlow?, requireApproval=false)` gates after planning; `executePlan` is shared by
the direct path and `resumeRun`. Decisions are membership-scoped and guarded against re-entry.

## 8. Frontend
Approvals tab renders the pending queue with the proposed plan and Approve/Reject actions; the run
start form gains a checkbox; the timeline shows a banner and links to the queue while paused.

## 9. AI
None — gating is pure orchestration; roles are unchanged.

## 10. Acceptance criteria
- [x] `requireApproval` run pauses at AWAITING_APPROVAL with a PENDING approval + `ApprovalRequired`.
- [x] Approve resumes to COMPLETED; reject stops at REJECTED; both emit the right events.
- [x] Re-deciding or deciding a non-awaiting run → 409; unknown → 404.
- [x] Reviewer queue lists project approvals with the plan + requirement.

## 11. Manual testing
```bash
# Start a gated run
curl -sX POST localhost:4000/api/v1/projects/<pid>/runs -H 'content-type: application/json' \
  -H 'cookie: ...' -H 'x-csrf-token: ...' \
  -d '{"requirement":"Build X","requireApproval":true}' | jq
# List + decide
curl -s 'localhost:4000/api/v1/projects/<pid>/approvals?status=PENDING' -H 'cookie: ...' | jq
curl -sX POST localhost:4000/api/v1/approvals/<id>/decision -H 'content-type: application/json' \
  -H 'cookie: ...' -H 'x-csrf-token: ...' -d '{"decision":"APPROVED"}' | jq
```

## 12. Definition of Done
- [x] Gateway lint + typecheck + unit tests green (incl. approval flow); web typecheck + lint + build.
- [x] OpenAPI parses; migration + schema generate cleanly.
- [x] Roadmap updated.

## 13. Rollback
Drop the approvals routes/methods + the gate branch (fall back to always-execute), remove the
`Approval` model/migration, and restore the `ComingSoon` Approvals stub.
