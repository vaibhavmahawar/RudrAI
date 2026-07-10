# Milestones

The build plan for Rudra AI, expressed as **milestones** (not phases). Each milestone is a
2–4 day, independently shippable slice with a full spec using the
[milestone template](_template.md) (12 sections + Definition of Done + Rollback).

## How milestones work

- **Vertical slices:** each milestone delivers working, tested behavior end-to-end where
  possible (DB → backend → API → UI), not a horizontal layer.
- **Dependency-ordered:** a milestone lists its prerequisites; don't start one until its deps
  are Done.
- **Spec-first:** the milestone doc is written and reviewed before code. Its **Coding-agent
  prompt** (§12) is the exact instruction handed to Claude/Cursor/Codex.
- **Done means done:** acceptance criteria met + tests green + Definition of Done checked
  (Level 14 §8). "Code written" is not "done."
- Each milestone references the relevant **Levels** and **ADRs** rather than restating them.

## Roadmap

> Estimates assume one focused engineer (or coding agent + reviewer). Grouped by track;
> numbers are the build order.

### Foundation
| # | Milestone | Delivers | Depends on |
|---|-----------|----------|------------|
| 0 | [Foundation & Scaffolding](00-foundation.md) | Monorepo, Compose deps, CI, shared packages, `db` package + first migration | — |
| 1 | [Authentication](01-authentication.md) | Register/login/logout/session, argon2, CSRF, auth audit | 0 |
| 2 | [Organizations & Members](02-organizations-members.md) | Orgs, memberships, roles | 1 |
| 3 | [Projects](03-projects.md) | Project CRUD, tenancy scoping, projects UI | 2 |
| 4 | [Repositories & Integrations](04-repositories-integrations.md) | Connect repo, store GitHub token (encrypted) | 3 |
| 4b | [Repository Validation](04b-repository-validation.md) | Validate/refresh a repo via the GitHub API (injectable client) | 4 |

### AI backbone
| # | Milestone | Delivers | Depends on |
|---|-----------|----------|------------|
| 5 | [AI Gateway](05-ai-gateway.md) | ModelProvider (OpenAI/Anthropic/local/mock) + registry, token-guarded internal seam | 3 |
| 6 | [Prompt Registry](06-prompt-registry.md) | Versioned prompts CRUD + deterministic rendering | 5 |
| 7 | [Conversation Engine](07-conversation-engine.md) | Conversations/messages, run skeleton, SSE streaming | 5, 6 |
| 8 | [Memory (pgvector)](08-memory-pgvector.md) | Embedding pipeline (contentHash), semantic search | 5 |

### Tool runtime
| # | Milestone | Delivers | Depends on |
|---|-----------|----------|------------|
| 9 | [MCP Runtime](09-mcp-runtime.md) | Registry, discovery, permissions, execution, tracing | 5 |
| 10 | [Filesystem Tool](10-filesystem-tool.md) | `fs.read/write/list/search`, sandbox | 9 |
| 11 | [GitHub Tool](11-github-tool.md) | `github.readRepo/openPR/comment` | 4, 9 |

### Knowledge graph
| # | Milestone | Delivers | Depends on |
|---|-----------|----------|------------|
| 12 | [Knowledge Graph Sync](12-knowledge-graph-sync.md) | Neo4j model, incremental sync (stdlib parse; tree-sitter later) | 4, 8 |
| 13 | [Graph Traversals & API](13-graph-traversals.md) | Callers/callees/impact/search/overview + Redis cache (function-level; table/API deferred) | 12 |

### Engineering Roles
| # | Milestone | Delivers | Depends on |
|---|-----------|----------|------------|
| 14 | [Orchestrator + Planner](14-orchestrator-planner.md) | Run state machine, shared-state hand-off, Planner role (downstream roles generic until M15+) | 6, 7, 9 |
| 15 | [Architect Role](15-architect-role.md) | Context Builder (graph context, offline-degrading) + Architect design/ADR outputs | 14, 13 |
| 16 | [Backend Engineer Role](16-backend-role.md) | MCP tool-calling loop + code generation via fs tools | 14, 10, 15 |
| 17 | [Frontend Engineer Role](17-frontend-role.md) | Shared CodingRole base + component generation via fs tools | 16, 14, 10 |
| 18 | [QA Role](18-qa-role.md) | Constrained proc.run tool + test generation & execution (pass/fail) | 16, 10, 9 |
| 19 | [Security Role](19-security-role.md) | Read-only reviewer: vuln/secret/authz findings | 16, 13 |
| 20 | [Documentation Role](20-docs-role.md) | Docs/ADR/README generation via fs tools | 16, 17 |
| 21 | [DevOps Role](21-devops-role.md) | CI/CD + Dockerfile + deploy config generation (all 8 roles now real); PR capability wired (github.openPR/readRepo, surfaces `pullRequest`). Auto branch-push from workspace deferred (needs git-push tool). | 11, 16 |

### Product surfaces
| # | Milestone | Delivers | Depends on |
|---|-----------|----------|------------|
| 22 | [Observability & Events](22-observability-events.md) | Event catalog wiring, Activity feed API + UI | 7 |
| 23 | [Engineering Timeline UI](23-timeline-ui.md) | Timeline + Node Inspector + Live Console | 14, 22 |
| 24 | [Human Approval Flow](24-approval-flow.md) | Approval gate, reviewer queue + UI | 14, 22 |
| 25 | [Evaluation](25-evaluation.md) | Eval suites (weighted rubrics), LLM-as-judge scoring, results UI | 14, 22 |
| 26 | [Knowledge Graph UI](26-knowledge-graph-ui.md) | Graph tab: overview + search + neighborhood explorer + blast-radius (dependency-free SVG; Cytoscape deferred) | 13 |
| 27 | [Dashboard](27-dashboard.md) | Project KPIs: runs/cost/roles/tools/eval pass-rate/approvals aggregation + Overview UI | 22, 25 |

### Ship
| # | Milestone | Delivers | Depends on |
|---|-----------|----------|------------|
| 28 | [Deployment (Compose prod-lite)](28-deployment.md) | Dockerized full stack: Caddy edge (TLS) + SPA/API proxy, Prisma migrate init job, pg_dump backup sidecar | most |
| 29 | [Hardening](29-hardening.md) | Global rate limit, security headers (nosniff/frame/CSP/HSTS), body limit, canonical 404/413, perf-budget hook + Caddy headers | 28 |
| 30 | [Docs & Release](30-docs-release.md) | README, ADR sweep (adds ADR-0007), v0.1.0 release notes | 29 |

> ~30 milestones. Additional roles/tools/languages become follow-on milestones (31+).

## Status

| State | Milestones |
|---|---|
| Built (code) | 0, 1, 2, 3, 4, 4b, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21 (DevOps role + PR capability; branch-push deferred), 22, 23, 24, 25, 26, 27, 28, 29, 30 — **v0.1.0** |
| Planned | — (follow-on milestones 31+) |
