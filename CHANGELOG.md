# Changelog

All notable changes to Rudra AI are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] — 2026-07-02

First tagged cut. Delivers the full v1 build plan (Milestones 0–30): a self-hostable autonomous
engineering platform with specialized AI Engineering Roles, an Engineering Timeline, a code
knowledge graph, semantic memory, evaluation, and single-node Compose deployment. Full narrative in
[docs/releases/v0.1.0.md](docs/releases/v0.1.0.md).

### Added

- **Foundation** — pnpm + `uv` monorepo, Compose dev deps, CI, shared packages, Prisma `db` package.
- **Auth & tenancy** — register/login/logout sessions (argon2), CSRF, orgs/members/roles, projects,
  repository connection with encrypted GitHub tokens (`SecretBox`) + API validation.
- **AI backbone** — model-agnostic gateway (OpenAI/Anthropic/local/**mock**), versioned prompt
  registry, conversation engine with SSE run streaming, pgvector semantic memory.
- **Tool runtime** — MCP runtime with permissions/tracing; `fs.*` (sandboxed), `github.*`,
  `proc.run` (constrained) tools.
- **Knowledge graph** — Neo4j model + incremental sync; callers/callees/impact/search/overview with
  Redis cache.
- **Engineering Roles** — orchestrator + Planner, and Architect, Backend, Frontend, QA, Security,
  Docs, DevOps roles over a shared `CodingRole` base and tool-calling loop.
- **Product surfaces** — activity feed, Engineering Timeline UI (inspector + live console), human
  approval gate, evaluation (weighted rubrics + LLM-as-judge), knowledge-graph UI, project dashboard.
- **Ship** — production-lite Docker Compose (Caddy edge + TLS, migrate init job, pg_dump backup
  sidecar); hardening (global rate limit, security headers, body limit, canonical 404/413,
  perf-budget hook).
- **Docs** — root README, ADRs 0001–0007, 30 milestone specs, public OpenAPI contract.

### Known limitations

- Model providers default to a deterministic **mock**; real providers require API keys.
- DevOps role can open PRs but **auto branch-push from the workspace is deferred** (no git-push tool).
- Graph UI uses a dependency-free **SVG** explorer (Cytoscape deferred).
- Integration tests need Docker (testcontainers) and are skipped when unavailable.
- **Single-node Compose** only — no horizontal scaling or zero-downtime deploys yet.

[0.1.0]: https://example.com/rudra-ai/releases/tag/v0.1.0
