# Level 6 — API Contracts

| | |
|---|---|
| **Product** | Rudra AI — *Autonomous Engineering Platform* |
| **Document** | Level 6 — API Contracts |
| **Status** | Draft |
| **Version** | 0.1 |
| **Last updated** | 2026-07-01 |
| **Depends on** | [Level 2](../architecture/level-2-architecture.md), [Level 4](../architecture/level-4-folder-structure.md), [Level 5](../db/level-5-database-design.md), [ADR-0001](../adr/ADR-0001-polyglot-backend.md) |
| **Consumed by** | web (generated client), api-gateway, mcp-runtime, ai-engine; every backend/frontend milestone |

> **Purpose.** Define every endpoint precisely: method, path, request, response, validation,
> status codes, and errors. There are **two surfaces**: the **Public API** (`web` →
> `api-gateway`, the only internet-facing surface) and the **Internal API** (the TS↔Py seam,
> `api-gateway` → `ai-engine` → `mcp-runtime`). The machine-readable OpenAPI lives in
> `packages/api-contracts/`; this document is the authoritative human spec, and generated TS
> types + Pydantic models are derived from it (ADR-0001; CI fails on drift).

---

## 1. Global conventions

| Aspect | Rule |
|---|---|
| **Base path** | Public: `/api/v1`. Internal: `/internal` (not exposed publicly). |
| **Versioning** | URL-versioned (`/v1`). Breaking changes → `/v2`; additive changes stay in `/v1`. |
| **Format** | `application/json` (UTF-8) except SSE streams (`text/event-stream`). |
| **Auth (public)** | Session cookie (`httpOnly`, `Secure`, `SameSite=Lax`), issued at login; session stored in Redis (ADR-0003). |
| **Auth (internal)** | `X-Internal-Token` shared secret + Compose-network isolation. `ai-engine`/`mcp-runtime` reject any request lacking it. |
| **CSRF** | State-changing public requests require `X-CSRF-Token` (double-submit) since auth is cookie-based. |
| **Tenancy** | Every resource is scoped by org/project derived from the session; cross-tenant access → `403`. Never trust client-supplied `orgId`. |
| **IDs** | cuid strings (Level 5). Path params validated as cuid. |
| **Timestamps** | ISO-8601 UTC (`2026-07-01T10:00:00Z`). |
| **Pagination** | Cursor-based: `?limit=<1..100, default 20>&cursor=<opaque>`. Response: `{ "data": [...], "nextCursor": string | null }`. |
| **Idempotency** | `POST` that starts work (e.g. run creation) accepts optional `Idempotency-Key` header; replays return the original result. |
| **Rate limiting** | Per-user/IP via Redis; responses carry `RateLimit-Limit/Remaining/Reset`; `429` on exceed. |
| **Validation** | Request bodies validated by zod (gateway) / Pydantic (ai-engine). Invalid → `422` with field errors. |
| **Correlation** | Every response carries `X-Request-Id`; it is echoed into events/audit for tracing. |

## 2. Error model (normative)

All errors share one envelope:

```json
{
  "error": {
    "code": "PROJECT_NOT_FOUND",
    "message": "Project 'abc' was not found.",
    "details": [{ "field": "slug", "issue": "not_found" }],
    "requestId": "req_01H..."
  }
}
```

| HTTP | `code` examples | Meaning |
|---|---|---|
| 400 | `BAD_REQUEST`, `MALFORMED_JSON` | Client sent an unusable request |
| 401 | `UNAUTHENTICATED` | Missing/invalid session |
| 403 | `FORBIDDEN`, `CROSS_TENANT` | Authenticated but not allowed |
| 404 | `*_NOT_FOUND` | Resource missing or not visible to tenant |
| 409 | `CONFLICT`, `ALREADY_EXISTS` | Unique/state conflict (e.g. duplicate slug) |
| 422 | `VALIDATION_FAILED` | Body/params failed schema validation (`details` = field errors) |
| 429 | `RATE_LIMITED` | Throttled |
| 500 | `INTERNAL` | Unexpected server error (never leaks internals) |
| 502/504 | `UPSTREAM_ERROR`, `UPSTREAM_TIMEOUT` | ai-engine / provider / tool failure surfaced to caller |

`code` values are a closed enum shared via `packages/shared`. Clients switch on `code`, never
on `message`.

## 3. Public API — endpoint catalog

> All paths are prefixed with `/api/v1`. "Auth" = requires a valid session. "Scope" = the
> membership role required.

### 3.1 Auth & session
| Method | Path | Purpose | Auth |
|---|---|---|---|
| POST | `/auth/register` | Create user + first org | no |
| POST | `/auth/login` | Start session (sets cookie) | no |
| POST | `/auth/logout` | End session | yes |
| GET | `/auth/me` | Current user + memberships | yes |
| POST | `/auth/csrf` | Fetch a CSRF token | yes |

### 3.2 Organizations & members
| Method | Path | Purpose | Scope |
|---|---|---|---|
| GET | `/orgs` | List my orgs | member |
| POST | `/orgs` | Create org | — |
| GET | `/orgs/:orgId` | Get org | member |
| PATCH | `/orgs/:orgId` | Update org | admin |
| GET | `/orgs/:orgId/members` | List members | member |
| POST | `/orgs/:orgId/members` | Invite/add member | admin |
| PATCH | `/orgs/:orgId/members/:userId` | Change role | admin |
| DELETE | `/orgs/:orgId/members/:userId` | Remove member | admin |

### 3.3 Projects & repositories
| Method | Path | Purpose | Scope |
|---|---|---|---|
| GET | `/orgs/:orgId/projects` | List projects | member |
| POST | `/orgs/:orgId/projects` | Create project | member |
| GET | `/projects/:projectId` | Get project | member |
| PATCH | `/projects/:projectId` | Update project | member |
| DELETE | `/projects/:projectId` | Soft-delete project | admin |
| GET | `/projects/:projectId/repositories` | List repos | member |
| POST | `/projects/:projectId/repositories` | Connect repo | member |
| POST | `/projects/:projectId/repositories/:repoId/sync` | Trigger graph+embedding sync | member |
| DELETE | `/repositories/:repoId` | Disconnect repo | member |

### 3.4 Integrations (credentials)
| Method | Path | Purpose | Scope |
|---|---|---|---|
| GET | `/projects/:projectId/integrations` | List (redacted) | admin |
| PUT | `/projects/:projectId/integrations/:provider` | Set/replace token | admin |
| DELETE | `/projects/:projectId/integrations/:provider` | Remove | admin |

### 3.5 Engineering Roles (agents) & prompts
| Method | Path | Purpose | Scope |
|---|---|---|---|
| GET | `/projects/:projectId/agents` | List configured roles | member |
| POST | `/projects/:projectId/agents` | Configure a role | member |
| GET | `/agents/:agentId` | Get role config | member |
| PATCH | `/agents/:agentId` | Update role config | member |
| DELETE | `/agents/:agentId` | Disable/soft-delete | member |
| GET | `/projects/:projectId/prompts` | List prompt keys/versions | member |
| POST | `/projects/:projectId/prompts` | Create prompt version | member |
| GET | `/prompts/:key/versions` | List versions of a key | member |

### 3.6 Conversations & runs (the Engineering Timeline)
| Method | Path | Purpose | Scope |
|---|---|---|---|
| GET | `/projects/:projectId/conversations` | List conversations | member |
| POST | `/projects/:projectId/conversations` | Create conversation | member |
| GET | `/conversations/:id/messages` | List messages (paginated) | member |
| POST | `/projects/:projectId/runs` | **Start a run** (a requirement → timeline) | member |
| GET | `/runs/:runId` | Run summary + status | member |
| GET | `/runs/:runId/stream` | **SSE** live tokens + step/event updates | member |
| GET | `/runs/:runId/steps` | Timeline nodes (ordered) | member |
| GET | `/runs/:runId/steps/:stepId` | **Node inspector** payload | member |
| GET | `/run-steps/:stepId/tool-calls` | Tool calls for a step | member |
| POST | `/runs/:runId/cancel` | Cancel a running run | member |

### 3.7 Approvals (human-in-the-loop)
| Method | Path | Purpose | Scope |
|---|---|---|---|
| GET | `/projects/:projectId/approvals?status=PENDING` | Reviewer queue | member |
| GET | `/approvals/:id` | Approval detail (links run/step) | member |
| POST | `/approvals/:id/decide` | Approve/reject with comment | member |

### 3.8 Evaluation
| Method | Path | Purpose | Scope |
|---|---|---|---|
| GET | `/projects/:projectId/eval-suites` | List suites | member |
| POST | `/projects/:projectId/eval-suites` | Create suite | member |
| GET | `/eval-suites/:id` | Get suite | member |
| PATCH | `/eval-suites/:id` | Update suite | member |
| POST | `/runs/:runId/evaluate` | Run a suite against a run | member |
| GET | `/runs/:runId/evaluations` | Results for a run | member |

### 3.9 Observability, search & graph
| Method | Path | Purpose | Scope |
|---|---|---|---|
| GET | `/projects/:projectId/events` | Activity feed (filter by `type`, `runId`, time) | member |
| GET | `/projects/:projectId/audit-logs` | Security/audit feed | admin |
| GET | `/projects/:projectId/search` | Semantic search over memory (pgvector) | member |
| GET | `/projects/:projectId/graph/search` | Knowledge-graph query (Level 10) | member |

## 4. Selected request/response contracts

### 4.1 `POST /api/v1/auth/register`
**Request**
```json
{ "email": "dev@acme.com", "password": "••••••••", "name": "Dev", "orgName": "Acme" }
```
Validation: `email` RFC-valid + unique (else `409 ALREADY_EXISTS`); `password` ≥ 12 chars;
`orgName` 2–64 chars.
**201**
```json
{ "user": { "id": "usr_…", "email": "dev@acme.com", "name": "Dev" },
  "org":  { "id": "org_…", "name": "Acme", "slug": "acme" } }
```

### 4.2 `POST /api/v1/projects/:projectId/runs` — start a run
**Request**
```json
{
  "requirement": "Build a notification service with email + webhook channels.",
  "conversationId": "cnv_…",         // optional
  "roleFlow": "DEFAULT",             // or explicit ["PLANNER","ARCHITECT",...]
  "autoApprove": false
}
```
Validation: `requirement` 1–8000 chars; project must have ≥1 enabled Planner agent
(else `409 CONFLICT: NO_PLANNER`). Accepts `Idempotency-Key`.
**202 Accepted** (work runs async; subscribe to the stream)
```json
{
  "run": { "id": "run_…", "status": "PENDING", "projectId": "prj_…", "createdAt": "…Z" },
  "streamUrl": "/api/v1/runs/run_…/stream"
}
```

### 4.3 `GET /api/v1/runs/:runId/steps/:stepId` — node inspector
Returns exactly the Engineering-Timeline inspector payload (Level 1 §6.2, backed by Level 5).
**200**
```json
{
  "id": "stp_…",
  "runId": "run_…",
  "roleType": "BACKEND",
  "title": "Backend Code Written",
  "sequence": 3,
  "status": "SUCCEEDED",
  "prompt": { "key": "backend.implement", "version": 4 },
  "reasoningSummary": "Generated Fastify routes + Prisma model for notifications…",
  "cost": "0.0142",
  "latencyMs": 8123,
  "evaluation": { "score": "0.92", "passed": true },
  "toolCalls": [
    { "id": "tc_…", "toolName": "fs.write", "status": "SUCCEEDED", "latencyMs": 40 }
  ],
  "filesChanged": [ { "path": "apps/api/notifications/routes.ts", "change": "added" } ],
  "startedAt": "…Z", "finishedAt": "…Z"
}
```

### 4.4 `POST /api/v1/approvals/:id/decide`
**Request** `{ "decision": "APPROVED", "comment": "LGTM" }` (`decision ∈ {APPROVED,REJECTED}`).
**200** returns updated approval; side effects: emits `HumanApproved`/`HumanRejected` event,
transitions the run (`APPROVED` → DevOps opens PR; `REJECTED` → back to Planner).
Deciding an already-decided approval → `409 CONFLICT`.

### 4.5 `GET /api/v1/projects/:projectId/search`
Query: `?q=<text>&sourceType=CODE|DOC|MESSAGE|APISPEC&limit=10`.
**200**
```json
{ "data": [ { "sourceType": "CODE", "sourceId": "apps/api/…/routes.ts",
              "score": 0.87, "snippet": "export async function …" } ],
  "nextCursor": null }
```

## 5. Streaming contract — `GET /runs/:runId/stream` (SSE)

`Content-Type: text/event-stream`. The gateway subscribes to Redis `stream:run:{runId}`
(ADR-0003) and forwards typed events. Named SSE events:

| SSE `event:` | `data` payload | Meaning |
|---|---|---|
| `step.started` | `{ stepId, roleType, title, sequence }` | a timeline node began |
| `token` | `{ stepId, delta }` | streamed model text |
| `tool.called` | `{ stepId, toolName, status }` | a tool was invoked |
| `step.finished` | `{ stepId, status, cost, latencyMs, evaluationScore? }` | node completed |
| `approval.required` | `{ approvalId, runId }` | run paused for human gate |
| `run.finished` | `{ runId, status, totalCost }` | terminal |
| `error` | `{ code, message }` | stream-level error |

Client reconnection uses the SSE `Last-Event-ID`; durable replay of missed steps is via
`GET /runs/:runId/steps` (Postgres), since Redis pub/sub is best-effort (ADR-0003).

## 6. Internal API (the TS↔Py seam)

Not internet-facing. Requires `X-Internal-Token`. Contracts are the *only* coupling across
languages (ADR-0001).

### 6.1 api-gateway → ai-engine
| Method | Path | Purpose |
|---|---|---|
| POST | `/internal/agents/run` | Execute a run; body: `{ runId, projectId, requirement, roleFlow, context }`. Streams progress back via Redis; returns `202`. |
| POST | `/internal/embeddings` | Embed content; body: `{ projectId, items:[{sourceType,sourceId,content}] }` → enqueues/updates `embeddings`. |
| POST | `/internal/evaluations/run` | Run an eval suite: `{ runId | runStepId, suiteId }` → returns scores. |
| GET | `/internal/health` | Liveness/readiness. |

### 6.2 ai-engine → mcp-runtime
| Method | Path | Purpose |
|---|---|---|
| GET | `/internal/tools` | Discover registered tools + input schemas (Level 9). |
| POST | `/internal/tools/run` | Execute a tool: `{ runStepId, toolName, input, permissions }`. Runtime enforces permission, timeout, retries, tracing; returns `{ status, output, latencyMs }` or a typed tool error. |
| GET | `/internal/health` | Liveness/readiness. |

**Internal error mapping:** tool/agent failures surface to the public caller as
`502 UPSTREAM_ERROR` / `504 UPSTREAM_TIMEOUT`, with the internal `requestId` preserved in the
event log for tracing (never leaked in the public message).

## 7. OpenAPI source of truth

- `packages/api-contracts/openapi.public.yaml` — the Public API.
- `packages/api-contracts/openapi.internal.yaml` — the Internal API.
- Generation: `infra/scripts/generate-types.sh` → `openapi-typescript` (TS clients/types) +
  `datamodel-code-generator` (Pydantic). CI diff-checks generated output; drift fails.

**Representative OpenAPI excerpt** (full spec authored during the relevant milestones):
```yaml
paths:
  /projects/{projectId}/runs:
    post:
      operationId: startRun
      parameters:
        - { name: projectId, in: path, required: true, schema: { type: string } }
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: '#/components/schemas/StartRunRequest' }
      responses:
        '202': { description: Accepted, content: { application/json: { schema: { $ref: '#/components/schemas/StartRunResponse' } } } }
        '409': { $ref: '#/components/responses/Conflict' }
        '422': { $ref: '#/components/responses/ValidationFailed' }
```

## 8. Open questions

| # | Question | Resolved in |
|---|---|---|
| API1 | SSE vs WebSocket for the run stream (carries A3)? | Level 7 |
| API2 | Bearer-token/PAT auth for programmatic (non-browser) API access at v1? | Auth milestone |
| API3 | GraphQL facade over the graph endpoints, or REST-only? | Level 10 |

## 9. Changelog

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-07-01 | Initial draft: global conventions, error model, full public endpoint catalog, key request/response contracts, SSE streaming contract, internal TS↔Py seam, OpenAPI source-of-truth + excerpt. |
