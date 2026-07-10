# Level 1 — Product Vision

| | |
|---|---|
| **Product** | **Rudra AI** — *Autonomous Engineering Platform* |
| **Document** | Level 1 — Product Vision |
| **Status** | Draft |
| **Version** | 0.2 |
| **Owner** | Core team |
| **Last updated** | 2026-07-01 |
| **Depends on** | — (root document) |
| **Consumed by** | All subsequent Levels; every ADR must trace back to a principle here. |

## 0. Name & identity

**Rudra AI — *Autonomous Engineering Platform*.**

- **Brand:** *Rudra AI*. Short, memorable, searchable. In Hindu philosophy, **Rudra** signals
  transformation — destruction of the old and creation of the new — an apt metaphor for a
  platform that refactors code, modernizes APIs, and automates engineering work.
- **Descriptor:** *Autonomous Engineering Platform*. The brand names it; the descriptor says
  what it does (cf. *Cursor — AI Code Editor*, *LangGraph — Agent Orchestration Framework*).

**Identity statement (the elevator pitch):**

> Rudra AI is an autonomous engineering platform that **understands software systems**,
> **orchestrates specialized AI Engineering Roles**, and **assists developers in designing,
> testing, documenting, and evolving applications from requirements to deployment.**

> **Purpose of this document.** Level 1 fixes the *why*. Every architectural choice,
> schema, endpoint, and agent defined later must be justifiable against the vision,
> principles, and non-goals stated here. If a later decision cannot be traced back to
> something on this page, either the decision is wrong or this page is incomplete.

---

## 1. One-sentence vision

**Rudra AI is a self-hostable autonomous engineering platform where specialized AI
Engineering Roles — coordinated like a real engineering team — design, build, test, secure,
document, and evolve software against a shared understanding of the codebase, with every step
visible on an Engineering Timeline.**

Its core is a code knowledge graph and semantic memory built in from the start, not bolted
on — and its signature surfaces are **Engineering Roles** (§6.1) and the **Engineering
Timeline** (§6.2).

## 2. The problem

Building serious AI-agent systems today means stitching together four categories of tools
that were never designed to work as one:

1. **Orchestration** — defining how agents plan, call tools, and hand off work
   (e.g. LangGraph, CrewAI, AutoGen).
2. **Observability & evaluation** — tracing what actually happened, scoring outputs,
   catching regressions (e.g. LangSmith, Langfuse, Arize).
3. **Agentic coding & tool execution** — giving agents safe access to a filesystem, Git,
   shell, and external services (e.g. Cursor, MCP servers).
4. **Codebase understanding** — knowing which function calls which API, which endpoint
   touches which table (today: nothing integrated; ad-hoc scripts and RAG).

Each layer is a separate vendor, a separate account, a separate data model, and a separate
mental model. The seams between them are where the pain lives:

- **Context is lost at every boundary.** The orchestrator doesn't know what the tracer saw;
  the tracer doesn't understand the codebase; the coding tool doesn't share memory with the
  agents.
- **Debugging is archaeology.** When an agent does the wrong thing, you reconstruct the run
  from partial logs across three systems.
- **Evaluation is disconnected from execution.** Evals run in a lab, not against the same
  runtime and tools that production uses, so they drift.
- **The codebase is opaque to the agents.** Agents retrieve text chunks but have no
  structural model of the system they're modifying — no "this function is called by that
  endpoint, which writes to this table."
- **You can't self-host the whole thing.** Data-sensitive teams cannot send code and traces
  to multiple SaaS vendors.

> **Thesis.** These four concerns are not separate products. They are one loop —
> *plan → act → observe → evaluate → learn* — and the value is unlocked precisely by keeping
> them on one shared data model.

## 3. Who it's for (personas)

> Detailed persona sheets live in `personas.md` (planned). Summaries below.

### P1 — Joy, the AI Platform Engineer *(primary)*
Owns her company's internal agent infrastructure. Needs to define agents, wire tools
safely, trace every run, and prove reliability to stakeholders. Cares about self-hosting,
permissions, and auditability. **RudraAI is her control plane.**

### P2 — Smile, the Application Developer *(primary)*
Uses agents to work on a real repository — refactors, code review, doc generation. Wants
the agent to actually *understand* the codebase and wants to see exactly what it did before
approving. **RudraAI is his agentic workbench + review gate.**

### P3 — Sam, the Staff/Lead Engineer & Reviewer *(secondary)*
Approves agent actions, reviews traces, sets guardrails and evaluation criteria. Answers
"can we trust this?" **RudraAI is his observability + governance surface.**

### P4 — Mia, the Hiring Manager / Technical Evaluator *(meta-persona)*
Not a product user — the audience for this project *as a portfolio artifact*. Judges
whether the author can do product thinking, architecture, and disciplined engineering, not
just write code. **RudraAI's documentation is the deliverable for her.**

## 4. What users can do (capabilities, not features)

- **Model a project + its repository** so every Engineering Role shares one structural
  understanding of the code (the knowledge graph).
- **Delegate work to a team of Engineering Roles** (§6.1) — Planner, Architect, Backend,
  Frontend, QA, Security, Documentation, DevOps — coordinated like a real engineering team,
  each with explicit tools and permissions.
- **Give roles safe tools** via an MCP runtime (filesystem, Git/GitHub, shell) with per-tool
  permissions, timeouts, retries, and full tracing.
- **Watch it happen on the Engineering Timeline** (§6.2) — every step is a clickable node
  exposing the prompt, tools invoked, files changed, reasoning summary, cost, latency, and
  evaluation score.
- **Evaluate** agent outputs with reusable eval suites, tied to the same runtime that
  produced them.
- **Remember** — semantic memory (pgvector) over code, docs, and conversation history so
  agents improve within and across runs.
- **Approve or block** — a human-in-the-loop gate for consequential actions, with an audit
  log.

## 5. What RudraAI is *not* (non-goals)

- **Not a foundation-model provider.** RudraAI orchestrates models; it does not train them.
- **Not a general no-code app builder.** It is opinionated toward engineering/agent
  workflows.
- **Not Kubernetes-native (initially).** Target is single-node Docker Compose; horizontal
  scale is explicitly deferred (see Level 15).
- **Not a hosted multi-tenant SaaS at launch.** Self-hosted, single-organization first.
  Hard multi-tenancy is a documented future extension, not a v1 requirement.
- **Not a replacement for your IDE.** It complements developer tooling; it is a platform,
  not an editor.

## 6. Why it's different (competitive positioning)

| Dimension | LangGraph | LangSmith | Cursor | **RudraAI** |
|---|---|---|---|---|
| Multi-agent orchestration | ✅ core | ❌ | partial | ✅ |
| Tracing & observability | ❌ | ✅ core | ❌ | ✅ |
| Evaluation suites | via LangSmith | ✅ | ❌ | ✅ |
| Agentic tool runtime (MCP) | library-level | ❌ | ✅ (IDE-scoped) | ✅ (server, permissioned) |
| Code **knowledge graph** | ❌ | ❌ | implicit index | ✅ **first-class (Neo4j)** |
| Semantic memory shared across layers | per-app | ❌ | IDE-scoped | ✅ **platform-wide (pgvector)** |
| Self-hostable *whole loop* | partial | limited | ❌ | ✅ **by design** |
| Human-in-the-loop approval + audit | DIY | ❌ | limited | ✅ |
| Single integrated data model | ❌ | ❌ | ❌ | ✅ |
| **Engineering Roles** (a modeled team, not generic agents) | ❌ | ❌ | ❌ | ✅ **signature** |
| **Engineering Timeline** (inspectable step-by-step) | ❌ | partial (traces) | ❌ | ✅ **signature** |

**The wedge:** the competitors are excellent *within one layer*. Rudra AI's bet is that the
**integration across all four layers on one data model** — with a **code knowledge graph as
a first-class citizen** — is where compounding value and defensibility live. LangSmith can't
tell you which function an agent touched and what depends on it. Cursor can't give you a
permissioned, audited tool runtime with reusable eval suites. LangGraph gives you the graph
of *the agent workflow* but not of *your codebase*. Rudra AI holds both graphs and connects
them.

Two product surfaces make this concrete and memorable — the **Engineering Roles** and the
**Engineering Timeline**.

### 6.1 Engineering Roles (not "agents")

Rudra AI does not present a bag of interchangeable "agents." It models a **software
engineering team**: each role has a real-world job description, its own tools, permissions,
memory, prompt, and KPIs. This framing is more intuitive to users and far more compelling to
evaluators — when someone says *"Build a notification service,"* Rudra AI responds like a
team, not a chatbot.

| Role | Charter (summary; full spec in Level 11) |
|---|---|
| 🧭 **Planner** | Decomposes a requirement into a plan and routes work to the right roles. |
| 🧠 **Architect** | System design, HLD/LLD, scalability review, ADRs. |
| 👨‍💻 **Backend Engineer** | APIs, GraphQL schemas, database migrations, services. |
| 🎨 **Frontend Engineer** | React components, state, accessibility checks. |
| 🧪 **QA Engineer** | Unit + integration tests, API validation. |
| 🔐 **Security Engineer** | Vulnerability + secret detection, authn/authz review. |
| 📖 **Documentation Engineer** | API docs, ADRs, README updates. |
| 🚀 **DevOps Engineer** | Dockerfiles, CI/CD, deployment configs. |

A typical delegation flow (default; configurable per Level 11):

```mermaid
flowchart TD
    R["Requirement received"] --> P["🧭 Planner"]
    P --> A["🧠 Architect"]
    A --> B["👨‍💻 Backend Engineer"]
    B --> Q["🧪 QA Engineer"]
    Q --> S["🔐 Security Engineer"]
    S --> D["📖 Documentation Engineer"]
    D --> H{"🧍 Human Approval"}
    H -->|approve| PR["🚀 DevOps → Pull Request"]
    H -->|reject| P
```

> **Terminology note:** internally these are still "agents" (the runtime primitive of Level
> 11), but the *product language* everywhere user-facing is **Engineering Role**. Level 11 is
> titled "Multi-Agent / Engineering Roles" to bridge the two.

### 6.2 The Engineering Timeline (signature feature)

Every task Rudra AI performs is rendered as an **Engineering Timeline**: an ordered,
**clickable** chain of steps from requirement to pull request.

```
Requirement Received → Architecture Generated → Backend Code Written →
Tests Generated → Security Review → Documentation Updated →
Human Approval → Pull Request Created
```

Each node, when clicked, exposes everything needed to trust and audit that step:

- **Prompt** used (exact, versioned)
- **Tools** invoked (with inputs/outputs)
- **Files changed** (diff)
- **Reasoning summary**
- **Cost** (tokens / spend)
- **Latency**
- **Evaluation score**

This is the demo that makes an interviewer stop scrolling: it turns opaque agent behavior
into a legible, inspectable engineering process. It is a *presentation* of the Level 13 event
stream (every node maps to stored events), so it is fully backed by durable data — not a UI
illusion. UI detail is specified in Level 12; the event model in Level 13.

## 7. Product principles

These are tie-breakers for every downstream decision.

1. **One data model.** Orchestration, traces, evals, memory, and the code graph share
   entities. No silos. *(Drives DB design in Level 5.)*
2. **Everything is an event.** If it happened, it's a traceable, replayable event.
   *(Drives Level 13.)*
3. **Self-hostable by default.** Every dependency must run in Docker Compose on one machine.
   *(Constrains Levels 2, 3, 15.)*
4. **Safe by construction.** Tools are permissioned, timed, retried, and logged; humans gate
   consequential actions. *(Drives Levels 9, 11.)*
5. **Structure over strings.** Prefer a graph/typed model of the codebase over raw text
   retrieval wherever feasible. *(Drives Level 10.)*
6. **Docs are the product.** Specification precedes implementation; the EDD is versioned
   like code. *(Drives the whole EDD process.)*
7. **Boring where it can be, novel where it must be.** Proven infrastructure (Postgres,
   Redis, Docker); innovation concentrated in the graph + agent loop.

## 8. The core loop

```mermaid
flowchart LR
    Plan["Plan\n(Planner agent)"] --> Act["Act\n(tools via MCP runtime)"]
    Act --> Observe["Observe\n(events + traces)"]
    Observe --> Eval["Evaluate\n(eval suites)"]
    Eval --> Learn["Learn\n(semantic memory)"]
    Learn --> Plan
    KG["Code Knowledge Graph"] -.context.-> Plan
    KG -.context.-> Act
    Observe -.updates.-> KG
```

Every Level exists to make one part of this loop real, observable, and safe.

## 9. Success metrics (North Star + supporting)

**North Star:** *Trustworthy autonomy* — the share of agent-proposed actions that a human
reviewer approves without modification, trending up over time on a fixed eval suite.

Supporting metrics:

- **Traceability:** 100% of agent actions reconstructable from stored events (target: 100%).
- **Eval coverage:** every agent has at least one eval suite gating its outputs.
- **Time-to-understand-a-run:** median minutes for a reviewer to explain what an agent did
  (target: down over time).
- **Self-host success:** clean bring-up via a single `docker compose up` on a fresh machine.

> Because the primary audience includes the technical evaluator (P4), a further success
> criterion is **documentation completeness**: any Level can be handed to a coding agent and
> implemented without clarifying questions.

## 10. Scope for v1 (portfolio target)

**In:** projects + repositories, code knowledge graph, MCP runtime with filesystem & GitHub
tools, the Engineering Roles (starting with Planner → Architect → Backend → QA → Security →
Documentation, with DevOps for PRs), the **Engineering Timeline**, event-based observability,
eval suites, semantic memory, human approval + audit, web UI, Docker Compose deployment.

**Out (documented as future work):** Kubernetes, hard multi-tenancy, marketplace of
third-party tools, fine-tuning, mobile clients, billing.

## 11. Key terms (mini-glossary)

- **Engineering Role** — the *product-facing* name for a configured agent with a real
  engineering job description (prompt + tools + permissions + memory + KPIs): Planner,
  Architect, Backend, Frontend, QA, Security, Documentation, DevOps (Level 11).
- **Agent** — the *runtime primitive* underlying an Engineering Role (Level 11).
- **Engineering Timeline** — the clickable, step-by-step visualization of a task from
  requirement to pull request; a presentation of the Level 13 event stream (Level 12).
- **Tool** — a permissioned capability exposed via the MCP runtime (e.g. `fs.read`,
  `github.openPR`).
- **Event** — an immutable record of something that happened (Level 13).
- **Knowledge Graph** — the Neo4j model of the codebase: repositories, files, functions,
  APIs, tables, developers, and their relationships (Level 10).
- **Semantic memory** — pgvector-backed embeddings of code, docs, and history (Level 8).
- **Eval suite** — a reusable set of checks/scores applied to agent outputs (Level 14).
- **MCP runtime** — the permissioned tool-execution service (Level 9).

## 12. Open questions (to resolve in later Levels)

| # | Question | Resolved in |
|---|---|---|
| Q1 | Exact agent hand-off protocol (shared state vs message passing)? | Level 11 |
| Q2 | Graph update strategy: on every commit, on demand, or incremental? | Level 10 |
| Q3 | Embedding refresh cadence and invalidation triggers? | Level 8 |
| Q4 | Which model providers are supported at launch, and the abstraction over them? | Levels 2–3 |
| Q5 | Boundary between Node/TS services and the Python/FastAPI AI layer? | Level 2 (ADR) |

## 13. Changelog

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-07-01 | Initial draft of Level 1 — Product Vision. |
| 0.2 | 2026-07-01 | Named the product **Rudra AI — Autonomous Engineering Platform**; added identity statement; introduced **Engineering Roles** (§6.1) and the **Engineering Timeline** (§6.2) as signature surfaces; updated capabilities, competitive matrix, scope, and glossary. |
