# Milestone 25 — Evaluation

| | |
|---|---|
| **Milestone** | 25 — Evaluation |
| **Status** | Implemented |
| **Estimated effort** | 3 days |
| **Depends on** | [14](14-orchestrator-planner.md), [22](22-observability-events.md) |
| **Levels referenced** | [8](../architecture/level-8-ai-engine.md §2–3), [11](../architecture/level-11-multi-agent.md), [13](../architecture/level-13-events.md §1) |

> Quality measurement for runs: define per-project **eval suites** (weighted rubrics), then have an
> **LLM-as-judge** score a completed run's work against a suite. Each evaluation is a durable
> **EvalResult** (per-criterion scores + rationale + weighted overall + PASS/FAIL) surfaced in an
> **Eval** tab. Wires the previously catalog-only `StepEvaluated` event.

---

## 1. Goal
- A project owns named **eval suites**: an ordered list of weighted `criteria` + a `passThreshold`.
- An **LLM-as-judge** (ai-engine, stateless) scores a completed run's step outputs against a suite's
  criteria (0–5 each); the gateway computes a weighted overall and a PASS/FAIL verdict and persists
  an `EvalResult`.
- The Eval tab lets a member author suites, run an evaluation against a completed run, and read
  results (overall + per-criterion + rationale).

## 2. Design decisions
- **D1 — Suite = weighted rubric.** `criteria: [{ key, description, weight }]` + `passThreshold`
  (0–5, default 3). Keys are lower-case dotted (like prompt keys) so scores map back stably.
- **D2 — Judge is stateless; the gateway owns data + math.** ai-engine gets a token-guarded
  `POST /internal/evaluations/judge` that takes the rubric + a pre-rendered **transcript** and returns
  per-criterion scores; it never touches the DB (Level 5 §0). The gateway builds the transcript from
  the run's persisted step outputs, computes the weighted overall, and persists the result — mirroring
  the run state-machine / role division of labour (Level 11 §2).
- **D3 — Synchronous evaluate.** `POST /runs/:runId/evaluate {suiteId}` calls the judge inline
  (longer client timeout, like graph sync) and returns the stored result — no async queue (single
  node), matching prompt-render's synchronous ai-engine call.
- **D4 — Scoring + offline determinism.** Overall = weighted mean of the **scored** criteria (0–5);
  `passed = overall ≥ passThreshold`. If the model returns no parseable scores the result is
  **UNSCORED** (`overallScore`/`passed` null) — the judge never fabricates a number. The judge prompt
  uses angle-bracket placeholders so the Mock provider's echo is unparseable, making offline
  evaluation deterministically UNSCORED (same technique as Planner/Architect).
- **D5 — Reuse the `StepEvaluated` event.** A successful evaluation emits the catalog-only
  `StepEvaluated` (run-level payload) for the Activity feed. It is **not** mapped to SSE — evaluations
  run against already-finished runs, so there is no live stream to forward to.
- **D6 — Member-scoped.** Any project `MEMBER` may author suites and evaluate runs (consistent with
  runs/approvals). `createdById` is recorded on suites + results.
- **D7 — Evaluate completed runs only.** A run must be `COMPLETED` to be evaluated (there is no work
  to judge otherwise) → `409 CONFLICT` if not.

## 3. Functional requirements
- FR-1 `POST /projects/:projectId/eval-suites` creates a suite (name, criteria≥1, passThreshold);
  `GET` lists a project's suites (newest first). `GET/PATCH /eval-suites/:id` reads/updates one.
- FR-2 `POST /runs/:runId/evaluate {suiteId}` builds the transcript, calls the judge, computes the
  overall + verdict, persists an `EvalResult`, emits `StepEvaluated`, and returns the result.
- FR-3 `GET /runs/:runId/evaluations` and `GET /projects/:projectId/evaluations` list results
  (newest first), each carrying its suite name for display.
- FR-4 A judge that returns no parseable scores yields an `UNSCORED` result (null overall/passed).
- FR-5 Unknown run/suite → `404`; suite from another project → `404`; non-`COMPLETED` run → `409`;
  ai-engine unreachable → `502 UPSTREAM_ERROR`.
- FR-6 Web: an Eval tab to author suites, pick a completed run + suite and evaluate, and read results.

## 4. Non-functional requirements
- Offline unit tests (fakes, no DB) cover suite create/list, evaluate (scored + unscored + upstream),
  and scoping errors. ai-engine judge route has an offline (mock → UNSCORED) test. Gateway + web
  typecheck/lint/build clean; ai-engine ruff/mypy/pytest clean.

## 5. Files to create / change
**db:** `schema.prisma` (`EvalSuite`, `EvalResult` models; `Project.evalSuites`, `Run.evaluations`);
migration `20260703120000_evaluations`.
**ai-engine:** `app/evaluation/__init__.py`, `app/evaluation/judge.py`; `app/api/evaluations.py`;
`app/main.py` (register router); `app/prompts/library.py` (`judge.evaluate` prompt); tests
`tests/test_evaluations_route.py`, `tests/test_judge.py`.
**gateway:** `lib/ai-engine.client.ts` (`judge` method); `modules/evaluations/*`
(schema/repository/service/controller/routes); `app.ts` (register). tests
`modules/evaluations/evaluations.service.test.ts`.
**contract:** `openapi.public.yaml` (eval-suite + evaluate + results paths + schemas).
**web:** `api/types.ts`, `api/eval.ts`, `pages/project/EvalPage.tsx`, `App.tsx` (route), `styles.css`.
**docs:** this file + roadmap.

## 6. Database changes
`EvalSuite` (project-scoped, soft-deletable, `criteria` jsonb + `passThreshold`) and `EvalResult`
(one judge run: `overallScore`, `passed`, `verdict`, `scores` jsonb, `summary`, `provider`, `model`).
Back-relations `Project.evalSuites` and `Run.evaluations`. Migration applies cleanly on top.

## 7. Backend
`EvaluationsService.evaluateRun` loads the run + steps, authorizes membership, validates the suite
belongs to the project and the run is COMPLETED, builds a bounded transcript, calls
`aiEngine.judge`, computes the weighted overall + verdict, persists, and emits `StepEvaluated`.

## 8. Frontend
Eval tab: a suite authoring form (name + `key: description` lines + threshold) and list; an
"evaluate" form (completed-run picker + suite picker); a results list with a verdict badge, overall
score, and per-criterion scores/rationale.

## 9. AI
Stateless `judge` module + `judge.evaluate` prompt. Parses a `{scores:[{key,score,rationale}],summary}`
JSON block, clamps scores to 0–5, keeps only known criterion keys, and degrades to UNSCORED offline.

## 10. Acceptance criteria
- [x] Create + list suites; author weighted criteria + threshold.
- [x] Evaluate a completed run → persisted result with per-criterion scores, weighted overall, verdict.
- [x] Mock/offline evaluation is deterministically UNSCORED (no fabricated scores).
- [x] `StepEvaluated` emitted; result appears in the Activity feed.
- [x] Scoping/state errors: 404 (unknown/foreign), 409 (non-completed), 502 (upstream).

## 11. Manual testing
```bash
# Create a suite
curl -sX POST localhost:4000/api/v1/projects/<pid>/eval-suites -H 'content-type: application/json' \
  -H 'cookie: ...' -H 'x-csrf-token: ...' \
  -d '{"name":"Baseline","criteria":[{"key":"correctness","description":"Does it meet the requirement?"},{"key":"clarity","description":"Is the output clear?"}]}' | jq
# Evaluate a completed run
curl -sX POST localhost:4000/api/v1/runs/<runId>/evaluate -H 'content-type: application/json' \
  -H 'cookie: ...' -H 'x-csrf-token: ...' -d '{"suiteId":"<sid>"}' | jq
# List results
curl -s localhost:4000/api/v1/projects/<pid>/evaluations -H 'cookie: ...' | jq
```

## 12. Definition of Done
- [x] Gateway lint + typecheck + unit tests green; web typecheck + lint + build; ai-engine ruff/mypy/pytest.
- [x] OpenAPI parses; migration + schema generate cleanly.
- [x] Roadmap updated.

## 13. Rollback
Drop the evaluations routes/module + the `judge` client method + ai-engine judge route/prompt,
remove the `EvalSuite`/`EvalResult` models + migration, and restore the `ComingSoon` Eval stub.
