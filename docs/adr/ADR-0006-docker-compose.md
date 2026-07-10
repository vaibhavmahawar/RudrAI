# ADR-0006 — Docker + Docker Compose for packaging and deployment

- **Status:** Accepted
- **Date:** 2026-07-01
- **Deciders:** Core team
- **Related:** Level 2 driver D3; Level 1 principle P3 (self-hostable); Level 15

## Context

RudraAI is a multi-service system (web, api-gateway, mcp-runtime, ai-engine + Postgres,
Redis, Neo4j). Principle P3 requires that the *entire* platform be self-hostable on one
machine with minimal ceremony, and the target profile is portfolio/interview-grade (real and
runnable, single node, **no Kubernetes initially**). We need reproducible packaging and a
one-command bring-up for evaluators and developers alike.

## Decision

- **Package** each service as a **Docker** image (multi-stage builds; slim runtime images).
- **Orchestrate** the full stack with **Docker Compose**: one `docker-compose.yml` defining
  all seven containers, one network, named volumes for Postgres/Neo4j/Redis persistence, and
  `.env`-driven config.
- **`docker compose up`** on a fresh machine brings up the whole platform. This is an
  explicit acceptance criterion (Level 1 §9: "self-host success").
- Deployment stages and the eventual scaling path are documented in [Level 15](../architecture/level-15-deployment.md):
  Local → Docker → Docker Compose → Production. Kubernetes is deferred, not designed-out.

## Alternatives considered

| Option | Why rejected (for v1) |
|--------|-----------------------|
| **Kubernetes (k8s / k3s) from day one** | Massive operational overhead for a single-node portfolio target; contradicts D3's "runs on one machine, minimal ceremony." Deferred to a documented future stage. |
| **Bare-metal / manual process management (systemd, pm2 + local DBs)** | Not reproducible across machines; painful multi-language, multi-DB setup; poor evaluator experience. |
| **PaaS (Render/Fly/Railway/Heroku-style)** | Convenient but cloud-coupled and not fully self-hostable; violates P3. Compose files can still deploy to several of these later. |
| **Nix / other reproducible-build tooling** | Strong reproducibility but a steep learning curve and unfamiliar to most evaluators; Docker is the industry lingua franca. |

## Consequences

**Positive**

- One-command, reproducible bring-up for any developer or evaluator (directly serves the P4
  persona and the self-host success metric).
- Environment parity between dev and the demo/production-lite target.
- Clean isolation and networking between the seven services.

**Negative / costs**

- Compose is single-host: no built-in horizontal scaling, rolling deploys, or self-healing
  (acceptable for v1; addressed in Level 15's scaling path).
- Image size/build-time discipline required (multi-stage builds, layer caching).
- Local resource footprint (three databases + four services) must stay laptop-friendly.

## When this stops being enough

- Need **horizontal scale, zero-downtime deploys, or self-healing** → graduate to Kubernetes
  (k3s first) using the same images; Compose files inform the manifests.
- Multiple environments / teams need managed infra → introduce IaC (Terraform) + a managed
  cloud, keeping images unchanged.
- Stateful DB operations (HA, backups, failover) outgrow single-node volumes → managed
  database services or operators.
