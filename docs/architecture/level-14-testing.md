# Level 14 — Testing

| | |
|---|---|
| **Product** | Rudra AI — *Autonomous Engineering Platform* |
| **Document** | Level 14 — Testing |
| **Status** | Draft |
| **Version** | 0.1 |
| **Last updated** | 2026-07-01 |
| **Depends on** | [Level 3](level-3-tech-stack.md), [Level 4](level-4-folder-structure.md), [Level 6](../api/level-6-api-contracts.md), [Level 8](level-8-ai.md), [Level 11](level-11-multi-agent.md) |
| **Consumed by** | Every milestone's Acceptance Criteria + Manual Testing sections |

> **Purpose.** Define the testing strategy per module and per test type (unit, integration,
> e2e, performance, security), plus the special problem of **testing AI** (non-deterministic
> outputs). Every milestone's acceptance criteria reference this Level.

---

## 1. Test pyramid & tools (Level 3 §9)

```
        e2e (Playwright)        ← few, critical user journeys
   integration (Vitest/Pytest + testcontainers)  ← service + real DB/Redis
        unit (Vitest / Pytest)  ← many, fast, isolated
```

| Layer | TS | Python | Data |
|---|---|---|---|
| Unit | Vitest | Pytest | mocks/fakes |
| Integration | Vitest + Fastify `inject` | Pytest + httpx | **testcontainers** (real Postgres/Redis/Neo4j) |
| E2E | Playwright | — | full Compose stack |
| Perf | k6 / autocannon | locust (optional) | staging-like stack |
| Security | see §6 | see §6 | — |

## 2. Unit tests

- **Backend (api-gateway/mcp-runtime):** services and repositories tested in isolation;
  repositories tested against an in-memory/fake or a transactional test DB. Controllers tested
  with mocked services. Every zod schema has boundary tests.
- **ai-engine:** context builder, prompt rendering (deterministic given variables), retry
  policy, output-contract parsers, provider abstraction (mocked providers).
- **web:** hooks + pure components (React Testing Library); no network (mock the api layer).
- **Coverage gate:** meaningful coverage on services/business logic (target ≥80% lines on core
  packages); generated code and glue excluded.

## 3. Integration tests

- **Real dependencies via testcontainers:** spin up Postgres(+pgvector), Redis, Neo4j.
- **api-gateway:** route → controller → service → repository → real DB, asserting Level 6
  contracts (status codes, error `code`s, pagination, tenancy isolation — a user cannot read
  another org's data).
- **mcp-runtime:** each tool's happy path **plus** a `PermissionDenied` and a `TIMEOUT` test
  (Level 9 §8 checklist).
- **ai-engine:** a full run against **mocked model providers** (deterministic canned
  responses) exercising the planning loop, tool calls to a stubbed mcp-runtime, event
  emission, and eval gating.
- **Migrations:** every Prisma migration applies cleanly forward on a fresh DB in CI.

## 4. End-to-end tests (Playwright)

Critical journeys against the full Compose stack (mocked providers):
1. Register → create org/project → connect repo.
2. Configure a role → start a run → watch the Timeline stream → inspect a node.
3. Run reaches `AWAITING_APPROVAL` → reviewer approves → PR step runs.
4. Reject path → run returns to Planner.
5. Semantic search returns results; graph blast-radius highlights subgraph.

E2E asserts the **observable product** (timeline nodes appear, inspector shows prompt/tools),
which transitively validates events (Level 13).

## 5. Testing AI (non-determinism)

The hard part most projects skip. Strategy:
- **Deterministic seams:** providers are mocked in unit/integration/e2e (fixed responses), so
  orchestration logic is tested deterministically.
- **Output contracts:** because every prompt has a structured output contract (Level 8 §3),
  parsing/validation is unit-testable regardless of model.
- **Eval suites as tests (Level 8 §7, Level 11):** each role's `self_evaluate()` suite is the
  quality gate; suites include:
  - **Assertion checks** (deterministic): does output satisfy schema? did tests pass? no
    secrets introduced?
  - **LLM-as-judge** (scored 0–1) for subjective quality, with a threshold.
  - **Golden/regression sets:** curated (requirement → expected properties) fixtures run
    against live models in a **nightly** (not per-PR) job to track quality drift; failures
    alert but don't block PRs (models change).
- **Grounding checks:** eval verifies the role cited real context chunks (Level 8 §8).

## 6. Performance & security testing

**Performance:**
- API latency budgets (e.g. p95 read endpoints < 200ms excluding model time); load-tested with
  k6/autocannon.
- Vector search latency on a seeded dataset; graph traversal latency on a seeded graph.
- SSE fan-out under N concurrent run streams.

**Security:**
- **SAST/deps:** ESLint security rules + `npm audit`/`pip-audit` in CI; secret scanning
  (gitleaks) as a hook + CI.
- **AuthZ tests:** tenancy isolation (no cross-org reads), permission enforcement (a role
  without `github:pr` cannot open a PR — verified at the MCP layer).
- **Tool sandbox tests:** path-traversal attempts rejected by `fs.*`; `shell.run` denylist
  enforced.
- **Prompt-injection tests:** adversarial content in retrieved context does not cause
  unpermitted tool use (Level 8 §8).
- This Level pairs with the on-demand **Security Review** and **Bugbot** reviews on PRs.

## 7. CI pipeline (per service)

```
lint (eslint/ruff) → type-check (tsc/mypy) → unit → integration (testcontainers)
→ build images → e2e (compose) → [nightly] eval regression + perf
```
Contract-drift check (generated types vs OpenAPI, Level 6 §7) runs in lint stage and fails on
mismatch. PRs blocked unless lint/type/unit/integration/e2e green.

## 8. Per-milestone testing obligation

Every milestone (template §10–11) must add: unit tests for new logic, an integration test for
new endpoints/tools (incl. an auth/permission negative test), and — if a user-visible flow —
an e2e assertion. "Done" is not "code written"; it is "tests green + acceptance criteria met."

## 9. Open questions

| # | Question | Resolved in |
|---|---|---|
| TS1 | Contract testing (Pact) across the TS↔Py seam, or rely on generated types + integration? | later |
| TS2 | Mutation testing on core packages? | later |

## 10. Changelog

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-07-01 | Initial draft: test pyramid + tooling, unit/integration(testcontainers)/e2e strategy, AI-testing approach (mocked seams, output contracts, eval suites incl. LLM-as-judge + golden sets), performance + security testing, CI pipeline, per-milestone testing obligation. |
