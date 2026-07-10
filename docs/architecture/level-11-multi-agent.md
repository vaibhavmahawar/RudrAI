# Level 11 — Multi-Agent / Engineering Roles

| | |
|---|---|
| **Product** | Rudra AI — *Autonomous Engineering Platform* |
| **Document** | Level 11 — Multi-Agent / Engineering Roles |
| **Status** | Draft |
| **Version** | 0.1 |
| **Last updated** | 2026-07-01 |
| **Depends on** | [Level 5](../db/level-5-database-design.md), [Level 8](level-8-ai.md), [Level 9](level-9-mcp-runtime.md), [Level 10](level-10-knowledge-graph.md) |
| **Consumed by** | [Level 12 (UI)](../frontend/level-12-ui.md), [Level 13](level-13-observability.md), [Level 14](level-14-testing.md) |

> **Purpose.** Define each **Engineering Role** (the product-facing name for an agent, Level 1
> §6.1): its responsibilities, memory, prompt, tools, permissions, and KPIs. Also define
> orchestration — how the Planner routes work and how roles hand off. Resolves **Q1**
> (hand-off protocol) and **AI3** (multi-model routing).

---

## 1. Runtime model

- An **agent** is the runtime primitive; an **Engineering Role** is a configured agent
  (Level 5 `agents` row) with a `roleType`, model, system prompt, tool allowlist, permissions,
  and KPIs.
- **Base class** `roles/base.Role` (Level 4 §6): `build_context()` (Level 8 §4),
  `select_and_call_tools()` (Level 8 §6 via MCP Level 9), `produce_output()` (against the
  prompt's output contract), `self_evaluate()` (Level 14 gate). Each role subclasses it.

## 2. Orchestration & hand-off (resolves Q1)

**Decision: shared-state orchestration with an explicit run state machine**, not free-form
agent-to-agent messaging.

- The **Planner** produces an ordered plan; the **orchestrator** (`orchestration/`) executes
  steps against a single **run state** persisted in Postgres (`runs` + `run_steps`).
- Roles do **not** call each other directly. Each role reads the shared run state (prior step
  outputs + graph/memory context) and writes its output back. This makes every hand-off a
  durable, inspectable `run_step` (the Engineering Timeline) rather than an ephemeral message.
- **Why shared-state over message-passing:** deterministic, replayable, and traceable (P2);
  no lost messages; the timeline *is* the hand-off log. Message-passing is noted as a future
  option for parallel/branching flows.

**Multi-model routing (AI3):** the orchestrator may assign a **cheaper model** to
planning/routing and a **stronger model** to code-producing roles, per each role's `model`
config — a cost lever with no code change.

## 3. Default role flow

```mermaid
flowchart TD
    R["Requirement"] --> P["🧭 Planner"]
    P --> A["🧠 Architect"]
    A --> B["👨‍💻 Backend"]
    A --> FE["🎨 Frontend"]
    B --> Q["🧪 QA"]
    FE --> Q
    Q --> S["🔐 Security"]
    S --> D["📖 Documentation"]
    D --> H{"🧍 Human Approval"}
    H -->|approve| DO["🚀 DevOps → PR"]
    H -->|reject| P
```

Flow is configurable per run (`roleFlow` in Level 6 `POST /runs`); the above is the default.
Roles with no work for a given requirement are skipped (`StepStatus.SKIPPED`).

## 4. Role catalog

> Each role: **Responsibilities · Memory · Prompt key · Tools · Permissions · KPIs.** Tools
> are enforced by MCP (Level 9); memory scope is a pgvector retrieval filter (Level 8 §5).

### 🧭 Planner
- **Responsibilities:** decompose the requirement into an ordered plan of role steps; choose
  the role flow; set budgets.
- **Memory:** prior runs for this project (plans + outcomes).
- **Prompt:** `planner.plan`.
- **Tools:** none (read-only reasoning) + graph `overview`.
- **Permissions:** `graph:read`.
- **KPIs:** plan acceptance rate; downstream step success rate; replans per run (lower better).

### 🧠 Architect
- **Responsibilities:** system/HLD-LLD design, ADRs, scalability review, interface contracts.
- **Memory:** existing ADRs, architecture docs, graph structure.
- **Prompt:** `architect.design`.
- **Tools:** `fs.read`, `fs.search`, graph traversals.
- **Permissions:** `fs:read`, `graph:read`.
- **KPIs:** design change requests at review; ADR completeness; downstream rework rate.

### 👨‍💻 Backend Engineer
- **Responsibilities:** APIs, services, GraphQL/DB migrations, business logic per the design.
- **Memory:** related code (graph + embeddings), conventions.
- **Prompt:** `backend.implement`.
- **Tools:** `fs.read`, `fs.write`, `fs.search`, graph.
- **Permissions:** `fs:read`, `fs:write`, `graph:read`.
- **KPIs:** eval pass rate; tests passing; diff size vs scope; rework after review.

### 🎨 Frontend Engineer
- **Responsibilities:** React components, state wiring, accessibility.
- **Memory:** `packages/ui`, related components, conventions.
- **Prompt:** `frontend.implement`.
- **Tools:** `fs.read`, `fs.write`, `fs.search`.
- **Permissions:** `fs:read`, `fs:write`.
- **KPIs:** eval pass rate; a11y checks passing; component reuse.

### 🧪 QA Engineer
- **Responsibilities:** unit + integration tests, API validation for produced code.
- **Memory:** test conventions, related tests.
- **Prompt:** `qa.test`.
- **Tools:** `fs.read`, `fs.write`, `shell.run` (run tests — guarded).
- **Permissions:** `fs:read`, `fs:write`, `shell:run`.
- **KPIs:** coverage delta; tests that catch injected faults; flaky-test rate.

### 🔐 Security Engineer
- **Responsibilities:** vulnerability + secret detection, authn/authz review of the change.
- **Memory:** security rules, past findings.
- **Prompt:** `security.review`.
- **Tools:** `fs.read`, `fs.search`, `shell.run` (scanners — guarded).
- **Permissions:** `fs:read`, `shell:run`.
- **KPIs:** true-positive findings; secrets caught; false-positive rate.

### 📖 Documentation Engineer
- **Responsibilities:** API docs, ADRs, README updates for the change.
- **Memory:** existing docs, the EDD.
- **Prompt:** `docs.write`.
- **Tools:** `fs.read`, `fs.write`.
- **Permissions:** `fs:read`, `fs:write`.
- **KPIs:** doc coverage of new endpoints; staleness caught.

### 🚀 DevOps Engineer
- **Responsibilities:** Dockerfiles, CI/CD, deployment configs; **opens the PR** on approval.
- **Memory:** infra conventions, existing CI.
- **Prompt:** `devops.ship`.
- **Tools:** `fs.read`, `fs.write`, `github.openPR`, `github.comment`.
- **Permissions:** `fs:read`, `fs:write`, `github:pr`.
- **KPIs:** CI green rate on opened PRs; deployment config validity.

## 5. Permissions summary (least privilege)

| Scope | Roles granted |
|---|---|
| `graph:read` | Planner, Architect, Backend |
| `fs:read` | all except Planner |
| `fs:write` | Backend, Frontend, QA, Docs, DevOps |
| `shell:run` | QA, Security (guarded, high danger — Level 9) |
| `github:pr` | DevOps only |

The Planner and read-only roles **cannot** write files; only DevOps can touch GitHub. This is
enforced by MCP (Level 9), not by prompt convention.

## 6. Memory discipline per role

- **Read scope:** each role retrieves memory filtered by `sourceType` relevant to it (e.g.
  Docs → DOC + APISPEC; Backend → CODE + relevant DOC). Prevents context bloat and leakage.
- **Write:** roles do not write memory directly; embeddings are produced by the pipeline
  (Level 8 §5) from artifacts they create (code/docs), keeping memory grounded in real output.

## 7. KPIs & evaluation linkage

Each role's KPIs are computed from `events` + `evaluations` (Levels 13/14) and shown per role
in the UI (Level 12). A role's `self_evaluate()` runs its bound eval suite (Level 14) as the
step gate (Level 8 §7). Persistent KPI regressions are a signal to revise the role's prompt
(new prompt version, Level 8 §3).

## 8. Open questions

| # | Question | Resolved in |
|---|---|---|
| RL1 | Parallel role execution (Backend ∥ Frontend) vs strictly sequential at v1? | perf milestone |
| RL2 | Role-to-role clarification requests (bounded messaging) — add later? | later |
| RL3 | Custom user-defined roles beyond the built-in 8? | post-v1 |

## 9. Changelog

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-07-01 | Initial draft: runtime model + base class; shared-state orchestration decision (Q1); default configurable role flow; full 8-role catalog (responsibilities/memory/prompt/tools/permissions/KPIs); least-privilege permission matrix; memory discipline; KPI/eval linkage. Resolves Q1, AI3. |
