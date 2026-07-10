# Rudra AI — *Autonomous Engineering Platform*

### Engineering Design Document (EDD)

> **Rudra AI is an autonomous engineering platform that understands software systems,
> orchestrates specialized AI Engineering Roles, and assists developers in designing,
> testing, documenting, and evolving applications from requirements to deployment.**

Under the hood it unifies multi-agent **orchestration**, **observability + evaluation**, and
an **agentic tool runtime** with a code **knowledge graph** and **semantic memory** — and
surfaces the work through an **Engineering Timeline**.

This is not a folder of notes. It is a versioned, source-of-truth specification precise
enough that a coding agent (Claude, Cursor, Codex, Gemini) can implement Rudra AI from it
with minimal ambiguity.

---

## How to read this

Start at **Level 1 (Product Vision)** and read top-down. Each Level builds on the ones
before it. The `adr/` directory holds the *why* behind every irreversible decision; when
a Level makes a choice, it links to the ADR that justifies it.

## Document tree

| Area | Path | Status |
|------|------|--------|
| **Overview** | | |
| Level 1 — Product Vision | [`00-overview/product-vision.md`](00-overview/product-vision.md) | Draft v0.1 |
| Glossary | `00-overview/glossary.md` | Planned |
| Personas (detail) | `00-overview/personas.md` | Planned |
| **Architecture** | | |
| Level 2 — Architecture | [`architecture/level-2-architecture.md`](architecture/level-2-architecture.md) | Draft v0.1 |
| Level 3 — Tech Stack (per-tech deep dives) | [`architecture/level-3-tech-stack.md`](architecture/level-3-tech-stack.md) | Draft v0.1 |
| Level 4 — Folder Structure | [`architecture/level-4-folder-structure.md`](architecture/level-4-folder-structure.md) | Draft v0.1 |
| Level 8 — AI Layer | [`architecture/level-8-ai.md`](architecture/level-8-ai.md) | Draft v0.1 |
| Level 9 — MCP Runtime | [`architecture/level-9-mcp-runtime.md`](architecture/level-9-mcp-runtime.md) | Draft v0.1 |
| Level 10 — Knowledge Graph | [`architecture/level-10-knowledge-graph.md`](architecture/level-10-knowledge-graph.md) | Draft v0.1 |
| Level 11 — Multi-Agent / Engineering Roles | [`architecture/level-11-multi-agent.md`](architecture/level-11-multi-agent.md) | Draft v0.1 |
| Level 13 — Observability | [`architecture/level-13-observability.md`](architecture/level-13-observability.md) | Draft v0.1 |
| Level 14 — Testing Strategy | [`architecture/level-14-testing.md`](architecture/level-14-testing.md) | Draft v0.1 |
| Level 15 — Deployment | [`architecture/level-15-deployment.md`](architecture/level-15-deployment.md) | Draft v0.1 |
| **Decisions** | | |
| Architecture Decision Records | [`adr/`](adr/) | ADR-0001..0006 Accepted |
| **Contracts** | | |
| Level 6 — API Contracts (OpenAPI) | [`api/level-6-api-contracts.md`](api/level-6-api-contracts.md) | Draft v0.1 |
| **Data** | | |
| Level 5 — Database Design + ER diagrams | [`db/level-5-database-design.md`](db/level-5-database-design.md) | Draft v0.1 |
| **Frontend** | | |
| Level 7 — Frontend | [`frontend/level-7-frontend.md`](frontend/level-7-frontend.md) | Draft v0.1 |
| Level 12 — UI Screens | [`frontend/level-12-ui.md`](frontend/level-12-ui.md) | Draft v0.1 |
| **Diagrams** | | |
| Sequence / component diagrams (Mermaid) | `diagrams/` | Planned |
| **Delivery** | | |
| Milestones (12-section template each) | [`milestones/`](milestones/) | Template + roadmap + M0, M1 drafted |

## The 15 Levels

1. **Product Vision** — why, who, what problem, how it differs.
2. **Architecture** — the reasoned choice of every major technology and boundary.
3. **Tech Stack** — per-technology deep dive: role, why, why-not-alternatives, limits.
4. **Folder Structure** — every folder and file, with a stated purpose.
5. **Database Design** — every table, column, relation, index.
6. **API Contracts** — every endpoint: request, response, validation, errors.
7. **Frontend** — every page and component.
8. **AI** — prompting, context construction, memory, tool selection, planning, retries.
9. **MCP Runtime** — registry, permissions, auth, discovery, execution, tracing.
10. **Knowledge Graph** — nodes, edges, properties, traversal, updates, caching.
11. **Multi-Agent / Engineering Roles** — each role's responsibilities, memory, prompt, tools, permissions, KPIs.
12. **UI** — every screen, drawn.
13. **Observability** — every traceable event.
14. **Testing** — unit, integration, e2e, performance, security per module.
15. **Deployment** — local → Docker → Compose → production (no Kubernetes initially).

## Working conventions

- **Diagrams** are authored in [Mermaid](https://mermaid.js.org/) (text in git, renders in
  GitHub and Cursor). ER, sequence, and component diagrams all live as `.md`/`.mmd`.
- **ADRs** follow the MADR-style format: Context → Decision → Alternatives → Consequences →
  "When this stops being enough." One decision per file, numbered `ADR-000N`.
- **Versioning.** Each Level carries a `Status` and `Version` header. Breaking changes to a
  contract bump its version and are noted in that document's changelog.
- **Milestone template (12 sections + 2 additions):** Goal · Functional Requirements ·
  Non-Functional Requirements · Folder Changes · Files to Create · Database Changes ·
  Backend · Frontend · AI · Acceptance Criteria · Manual Testing · Coding-Agent Prompt ·
  *Definition of Done checklist* · *Rollback / migration notes*.
- **Target profile:** portfolio / interview-grade — real and runnable, single-node Docker
  Compose, no Kubernetes initially.

## Generation status

We generate **one Level (or one milestone) per turn**, review, lock it, then advance.
Current position: **All 15 Levels drafted (v0.1) + ADR-0001..0006 accepted. Next stage: milestones (`milestones/`) using the 12+2-section template.**
