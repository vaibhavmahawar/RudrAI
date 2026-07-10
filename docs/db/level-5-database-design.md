# Level 5 — Database Design

| | |
|---|---|
| **Product** | Rudra AI — *Autonomous Engineering Platform* |
| **Document** | Level 5 — Database Design |
| **Status** | Draft |
| **Version** | 0.1 |
| **Last updated** | 2026-07-01 |
| **Depends on** | [Level 2](../architecture/level-2-architecture.md), [Level 3](../architecture/level-3-tech-stack.md), [ADR-0002](../adr/ADR-0002-postgresql.md), [ADR-0005](../adr/ADR-0005-pgvector.md) |
| **Consumed by** | Level 6 (API), Level 8 (memory), Level 13 (events), every backend milestone |

> **Purpose.** Define every table, column, type, relation, and index for the PostgreSQL
> system-of-record. This is the physical realization of principle **P1 (one data model)**:
> orchestration, timeline, evals, memory, and audit all reference the same rows. The code
> **knowledge graph** lives in Neo4j (Level 10) and references these rows by id — it is *not*
> duplicated here.

---

## 1. Schema ownership (resolves open question T1)

**Decision: Prisma is the single owner of the schema and all migrations.** The Python
`ai-engine` reads/writes the same database via SQLAlchemy models that **mirror** the
Prisma-defined schema; Python never authors migrations (no Alembic authorship).

- **Why single-owner:** two migration histories against one database is a guaranteed
  drift/deadlock source. One owner = one linear history.
- **Why Prisma is the owner:** the relational core (auth, projects, conversations) is
  TS-side; Prisma's migration workflow and the repo's [schema conventions](../../) are
  already adopted (Level 3 §0).
- **Python's contract:** `ai-engine` treats the schema as read-only-DDL. Its SQLAlchemy
  models are kept in sync via an introspection/generation step in CI (drift fails the build).
- **Rejected alternative** (split ownership by module): cleaner in theory, but two engines
  migrating one Postgres instance is operationally fragile at this scale.

## 2. Conventions (normative)

Aligned with the Prisma schema conventions rule:

- **Primary keys:** `id String @id @default(cuid())` unless a table is append-only + very
  high volume, where `BigInt @id @default(autoincrement())` is used (`events`).
- **Timestamps:** every table has `createdAt DateTime @default(now())`; mutable tables also
  have `updatedAt DateTime @updatedAt`.
- **Relations:** both sides declared with explicit `@relation`; foreign keys indexed.
- **Soft delete:** mutable top-level entities carry `deletedAt DateTime?` (nullable);
  queries filter it out. Append-only tables (`events`, `audit_logs`) are never deleted.
- **Enums** are Postgres enums (Prisma `enum`), not free strings, for closed sets.
- **JSON** uses `Json` (jsonb) for open/evolving payloads (tool I/O, event payloads); queried
  keys get GIN indexes.
- **Money/cost** stored as `Decimal` (never float) for spend; `latencyMs Int` for durations.
- **Multi-tenancy:** everything hangs off `Organization` → `Project`; queries always scope by
  the caller's org/project (enforced in the service layer, Level 6).

**Not in Postgres (per ADR-0003):** sessions, rate-limit counters, cache, live streaming
tokens, the BullMQ queue — all Redis. **Not in Postgres (per ADR-0004):** code-structure
graph (files→functions→APIs→tables relationships) — Neo4j.

## 3. Entity overview

| Domain | Tables |
|---|---|
| Identity & tenancy | `organizations`, `users`, `memberships` |
| Product | `projects`, `repositories`, `integrations` |
| Prompt registry | `prompts` |
| Engineering Roles | `agents` |
| Conversation | `conversations`, `messages` |
| Runs (Engineering Timeline) | `runs`, `run_steps`, `tool_calls` |
| Evaluation | `eval_suites`, `evaluations` |
| Human-in-the-loop | `approvals` |
| Observability | `events`, `audit_logs` |
| Semantic memory | `embeddings` |

## 4. ER diagram

```mermaid
erDiagram
    ORGANIZATION ||--o{ MEMBERSHIP : has
    USER ||--o{ MEMBERSHIP : has
    ORGANIZATION ||--o{ PROJECT : owns
    PROJECT ||--o{ REPOSITORY : contains
    PROJECT ||--o{ INTEGRATION : configures
    PROJECT ||--o{ AGENT : configures
    PROJECT ||--o{ CONVERSATION : has
    PROMPT ||--o{ AGENT : "system prompt"
    CONVERSATION ||--o{ MESSAGE : contains
    PROJECT ||--o{ RUN : has
    CONVERSATION ||--o{ RUN : "originates"
    RUN ||--o{ RUN_STEP : "timeline nodes"
    AGENT ||--o{ RUN_STEP : "performed by"
    RUN_STEP ||--o{ TOOL_CALL : invokes
    RUN ||--o{ APPROVAL : gated_by
    USER ||--o{ APPROVAL : decides
    PROJECT ||--o{ EVAL_SUITE : defines
    EVAL_SUITE ||--o{ EVALUATION : produces
    RUN_STEP ||--o{ EVALUATION : scored_by
    PROJECT ||--o{ EMBEDDING : indexes
    ORGANIZATION ||--o{ EVENT : scopes
    RUN ||--o{ EVENT : emits
    ORGANIZATION ||--o{ AUDIT_LOG : scopes
```

## 5. Enumerations

```prisma
enum MembershipRole { OWNER ADMIN MEMBER }
enum RoleType       { PLANNER ARCHITECT BACKEND FRONTEND QA SECURITY DOCS DEVOPS }
enum RepoProvider   { GITHUB }
enum RunStatus      { PENDING RUNNING AWAITING_APPROVAL APPROVED REJECTED COMPLETED FAILED CANCELLED }
enum StepStatus     { PENDING RUNNING SUCCEEDED FAILED SKIPPED }
enum MessageRole    { USER ASSISTANT SYSTEM TOOL }
enum ToolCallStatus { PENDING RUNNING SUCCEEDED FAILED TIMEOUT DENIED }
enum ApprovalStatus { PENDING APPROVED REJECTED }
enum ActorType      { SYSTEM USER ROLE }
enum SourceType     { CODE DOC MESSAGE APISPEC }
```

## 6. Table-by-table

> Each table lists notable columns and indexes; the canonical definition is the Prisma schema
> in §8. Standard `id`, `createdAt`, `updatedAt`, `deletedAt` omitted from prose where implied.

### 6.1 `organizations`
Top of the tenancy tree. `name`, `slug @unique`. Indexes: `slug`.

### 6.2 `users`
`email @unique`, `passwordHash` (argon2), `name`, `emailVerifiedAt?`. Sessions live in Redis,
not here. Index: `email`.

### 6.3 `memberships`
Join of user↔org with `role: MembershipRole`. `@@unique([userId, orgId])`. Indexes: `userId`,
`orgId`.

### 6.4 `projects`
`orgId` FK, `name`, `slug`, `description?`. `@@unique([orgId, slug])`. Index: `orgId`.

### 6.5 `repositories`
`projectId` FK, `provider: RepoProvider`, `url`, `defaultBranch`, `externalId` (provider repo
id), `lastSyncedAt?`. `@@unique([projectId, url])`. Indexes: `projectId`, `externalId`.

### 6.6 `integrations`
Per-project credentials for external providers (e.g. GitHub). `projectId` FK, `provider`,
`encryptedToken` (encrypted at rest — app-layer, key from env), `meta Json`.
`@@unique([projectId, provider])`. **Never** store raw tokens; encryption is mandatory.

### 6.7 `prompts` (Prompt Registry — Milestone 4)
Versioned prompt templates. `key`, `version Int`, `roleType: RoleType?`, `content`,
`variables Json`, `isActive Boolean`. `@@unique([key, version])`. Index: `key`. Prompts are
**append-only by version** (edits create a new version), which is what lets the timeline show
the *exact* prompt used per step.

### 6.8 `agents` (Engineering Role instances)
A project's configured Engineering Role. `projectId` FK, `roleType: RoleType`, `name`,
`enabled Boolean`, `model String`, `temperature Decimal`, `systemPromptId` FK→`prompts`,
`config Json` (tool allowlist, permissions, KPIs). `@@unique([projectId, roleType, name])`.
Indexes: `projectId`, `systemPromptId`.

### 6.9 `conversations`
`projectId`, `userId` (initiator), `title`. Indexes: `projectId`, `userId`.

### 6.10 `messages`
`conversationId`, `role: MessageRole`, `content`, `tokens Int?`, `agentId?` (if produced by a
role). Index: `conversationId`, `[conversationId, createdAt]` for ordered fetch.

### 6.11 `runs` (an Engineering Timeline)
A single task execution from requirement → PR. `projectId`, `conversationId?`, `requirement`
(text), `status: RunStatus`, `startedAt?`, `finishedAt?`, `totalCost Decimal @default(0)`,
`createdById` FK→`users`. Indexes: `projectId`, `[projectId, status]` (partial-friendly),
`[projectId, createdAt]`.

### 6.12 `run_steps` (the clickable timeline nodes)
The heart of the Engineering Timeline. One row per role action.
- `runId` FK, `agentId?` FK, `roleType: RoleType`, `sequence Int` (order in the run),
  `title` (e.g. "Backend Code Written"), `status: StepStatus`.
- Inspector payload (Level 1 §6.2): `promptId?` FK→`prompts`, `input Json`, `output Json`,
  `reasoningSummary?`, `cost Decimal @default(0)`, `latencyMs Int?`, `startedAt?`,
  `finishedAt?`. (Files-changed + tools are derived from `tool_calls`; eval score from
  `evaluations`.)
- `@@unique([runId, sequence])`. Indexes: `runId`, `[runId, sequence]`.

### 6.13 `tool_calls`
Every MCP tool invocation made within a step. `runStepId` FK, `toolName`, `input Json`,
`output Json?`, `status: ToolCallStatus`, `permissionGranted Boolean`, `latencyMs Int?`,
`error?`, `startedAt?`, `finishedAt?`. Indexes: `runStepId`, `toolName`.

### 6.14 `eval_suites`
`projectId`, `name`, `roleType?`, `definition Json` (checks/scorers). `@@unique([projectId,
name])`. Index: `projectId`.

### 6.15 `evaluations`
A scored result. `suiteId` FK, `runStepId?` FK, `runId?` FK, `score Decimal`,
`passed Boolean`, `details Json`. Indexes: `suiteId`, `runStepId`, `runId`.

### 6.16 `approvals` (human-in-the-loop)
`runId` FK, `status: ApprovalStatus @default(PENDING)`, `decidedById?` FK→`users`, `comment?`,
`decidedAt?`. Index: `runId`, `[status]` for the reviewer queue.

### 6.17 `events` (append-only observability — Level 13)
The durable, replayable stream that backs the Engineering Timeline. **High volume →
`BigInt autoincrement` id, no `updatedAt`, never deleted.**
- `type String` (e.g. `AgentStarted`, `ToolCalled`, `ModelReturned`, `RunFinished`),
  `actorType: ActorType`, `actorId?`, `orgId?`, `projectId?`, `runId?`, `runStepId?`,
  `payload Json`, `createdAt`.
- Indexes: `[runId, createdAt]` (timeline replay), `[projectId, createdAt]`,
  `[type, createdAt]`; GIN on `payload` if queried.

### 6.18 `audit_logs` (security/compliance subset)
Distinct from `events`: only sensitive, who-did-what-to-what actions (login, permission
change, integration token change, approval decision). `actorUserId?`, `action`, `targetType`,
`targetId`, `ip?`, `meta Json`, `createdAt`. Append-only. Indexes: `[orgId, createdAt]`,
`[action, createdAt]`.

> **Why two tables:** `events` is high-volume operational telemetry (drives the timeline);
> `audit_logs` is low-volume, security-critical, longer-retention, and separately access
> controlled. Mixing them would make compliance queries scan operational noise.

### 6.19 `embeddings` (semantic memory — pgvector, ADR-0005)
`projectId`, `sourceType: SourceType`, `sourceId String` (natural key of the embedded
object — e.g. file path, message id), `model String`, `dim Int`, `contentHash String`
(dedupe / staleness check), and the vector column. In Prisma the vector is
`Unsupported("vector(1536)")` (Prisma has no native vector type); the **HNSW index is created
via raw SQL in the migration** (see §7). `@@unique([projectId, sourceType, sourceId, model])`.
Indexes: `[projectId, sourceType]`; HNSW on the vector column.

## 7. pgvector specifics

- **Column:** `embedding vector(1536)` (dimension matches the embedding model; parameterized
  per model in Level 8). Declared in Prisma as `Unsupported("vector(1536)")`.
- **Index (raw SQL in migration):**
  ```sql
  CREATE INDEX embeddings_embedding_hnsw
    ON embeddings USING hnsw (embedding vector_cosine_ops)
    WITH (m = 16, ef_construction = 64);
  ```
- **Distance:** cosine (`vector_cosine_ops`) by default; must match the model's training.
- **Extension:** `CREATE EXTENSION IF NOT EXISTS vector;` in `infra/db/001-extensions.sql`,
  applied before the first migration.
- **Staleness:** `contentHash` lets the embedding pipeline (Level 8) skip re-embedding
  unchanged content and detect stale rows to refresh.

## 8. Prisma schema (canonical)

> Lives at `packages/db/schema.prisma`. Abbreviated relation back-references shown; all
> relations are declared on both sides per conventions.

```prisma
generator client { provider = "prisma-client-js" }
datasource db { provider = "postgresql"; url = env("DATABASE_URL") }

model Organization {
  id          String       @id @default(cuid())
  name        String
  slug        String       @unique
  memberships Membership[]
  projects    Project[]
  events      Event[]
  auditLogs   AuditLog[]
  createdAt   DateTime     @default(now())
  updatedAt   DateTime     @updatedAt
  deletedAt   DateTime?
}

model User {
  id              String       @id @default(cuid())
  email           String       @unique
  passwordHash    String
  name            String?
  emailVerifiedAt DateTime?
  memberships     Membership[]
  conversations   Conversation[]
  runs            Run[]
  approvals       Approval[]
  createdAt       DateTime     @default(now())
  updatedAt       DateTime     @updatedAt
  deletedAt       DateTime?
  @@index([email])
}

model Membership {
  id     String         @id @default(cuid())
  userId String
  orgId  String
  role   MembershipRole @default(MEMBER)
  user   User           @relation(fields: [userId], references: [id])
  org    Organization   @relation(fields: [orgId], references: [id])
  createdAt DateTime    @default(now())
  @@unique([userId, orgId])
  @@index([userId])
  @@index([orgId])
}

model Project {
  id            String        @id @default(cuid())
  orgId         String
  name          String
  slug          String
  description   String?
  org           Organization  @relation(fields: [orgId], references: [id])
  repositories  Repository[]
  integrations  Integration[]
  agents        Agent[]
  conversations Conversation[]
  runs          Run[]
  evalSuites    EvalSuite[]
  embeddings    Embedding[]
  createdAt     DateTime      @default(now())
  updatedAt     DateTime      @updatedAt
  deletedAt     DateTime?
  @@unique([orgId, slug])
  @@index([orgId])
}

model Repository {
  id            String       @id @default(cuid())
  projectId     String
  provider      RepoProvider @default(GITHUB)
  url           String
  defaultBranch String       @default("main")
  externalId    String?
  lastSyncedAt  DateTime?
  project       Project      @relation(fields: [projectId], references: [id])
  createdAt     DateTime     @default(now())
  updatedAt     DateTime     @updatedAt
  deletedAt     DateTime?
  @@unique([projectId, url])
  @@index([projectId])
  @@index([externalId])
}

model Integration {
  id             String       @id @default(cuid())
  projectId      String
  provider       RepoProvider
  encryptedToken String
  meta           Json?
  project        Project      @relation(fields: [projectId], references: [id])
  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt
  @@unique([projectId, provider])
  @@index([projectId])
}

model Prompt {
  id        String    @id @default(cuid())
  key       String
  version   Int
  roleType  RoleType?
  content   String
  variables Json?
  isActive  Boolean   @default(true)
  agents    Agent[]
  runSteps  RunStep[]
  createdAt DateTime  @default(now())
  @@unique([key, version])
  @@index([key])
}

model Agent {
  id            String    @id @default(cuid())
  projectId     String
  roleType      RoleType
  name          String
  enabled       Boolean   @default(true)
  model         String
  temperature   Decimal   @default(0.2)
  systemPromptId String?
  config        Json?
  project       Project   @relation(fields: [projectId], references: [id])
  systemPrompt  Prompt?   @relation(fields: [systemPromptId], references: [id])
  runSteps      RunStep[]
  createdAt     DateTime  @default(now())
  updatedAt     DateTime  @updatedAt
  deletedAt     DateTime?
  @@unique([projectId, roleType, name])
  @@index([projectId])
  @@index([systemPromptId])
}

model Conversation {
  id        String    @id @default(cuid())
  projectId String
  userId    String
  title     String?
  project   Project   @relation(fields: [projectId], references: [id])
  user      User      @relation(fields: [userId], references: [id])
  messages  Message[]
  runs      Run[]
  createdAt DateTime  @default(now())
  updatedAt DateTime  @updatedAt
  deletedAt DateTime?
  @@index([projectId])
  @@index([userId])
}

model Message {
  id             String       @id @default(cuid())
  conversationId String
  role           MessageRole
  content        String
  tokens         Int?
  agentId        String?
  conversation   Conversation @relation(fields: [conversationId], references: [id])
  createdAt      DateTime     @default(now())
  @@index([conversationId])
  @@index([conversationId, createdAt])
}

model Run {
  id             String     @id @default(cuid())
  projectId      String
  conversationId String?
  requirement    String
  status         RunStatus  @default(PENDING)
  startedAt      DateTime?
  finishedAt     DateTime?
  totalCost      Decimal    @default(0)
  createdById    String
  project        Project      @relation(fields: [projectId], references: [id])
  conversation   Conversation? @relation(fields: [conversationId], references: [id])
  createdBy      User         @relation(fields: [createdById], references: [id])
  steps          RunStep[]
  approvals      Approval[]
  evaluations    Evaluation[]
  events         Event[]
  createdAt      DateTime   @default(now())
  updatedAt      DateTime   @updatedAt
  @@index([projectId])
  @@index([projectId, status])
  @@index([projectId, createdAt])
}

model RunStep {
  id               String       @id @default(cuid())
  runId            String
  agentId          String?
  roleType         RoleType
  sequence         Int
  title            String
  status           StepStatus   @default(PENDING)
  promptId         String?
  input            Json?
  output           Json?
  reasoningSummary String?
  cost             Decimal      @default(0)
  latencyMs        Int?
  startedAt        DateTime?
  finishedAt       DateTime?
  run              Run          @relation(fields: [runId], references: [id])
  agent            Agent?       @relation(fields: [agentId], references: [id])
  prompt           Prompt?      @relation(fields: [promptId], references: [id])
  toolCalls        ToolCall[]
  evaluations      Evaluation[]
  createdAt        DateTime     @default(now())
  updatedAt        DateTime     @updatedAt
  @@unique([runId, sequence])
  @@index([runId])
}

model ToolCall {
  id                String         @id @default(cuid())
  runStepId         String
  toolName          String
  input             Json
  output            Json?
  status            ToolCallStatus @default(PENDING)
  permissionGranted Boolean        @default(false)
  latencyMs         Int?
  error             String?
  startedAt         DateTime?
  finishedAt        DateTime?
  runStep           RunStep        @relation(fields: [runStepId], references: [id])
  createdAt         DateTime       @default(now())
  @@index([runStepId])
  @@index([toolName])
}

model EvalSuite {
  id          String       @id @default(cuid())
  projectId   String
  name        String
  roleType    RoleType?
  definition  Json
  project     Project      @relation(fields: [projectId], references: [id])
  evaluations Evaluation[]
  createdAt   DateTime     @default(now())
  updatedAt   DateTime     @updatedAt
  @@unique([projectId, name])
  @@index([projectId])
}

model Evaluation {
  id        String     @id @default(cuid())
  suiteId   String
  runStepId String?
  runId     String?
  score     Decimal
  passed    Boolean
  details   Json?
  suite     EvalSuite  @relation(fields: [suiteId], references: [id])
  runStep   RunStep?   @relation(fields: [runStepId], references: [id])
  run       Run?       @relation(fields: [runId], references: [id])
  createdAt DateTime   @default(now())
  @@index([suiteId])
  @@index([runStepId])
  @@index([runId])
}

model Approval {
  id          String         @id @default(cuid())
  runId       String
  status      ApprovalStatus @default(PENDING)
  decidedById String?
  comment     String?
  decidedAt   DateTime?
  run         Run            @relation(fields: [runId], references: [id])
  decidedBy   User?          @relation(fields: [decidedById], references: [id])
  createdAt   DateTime       @default(now())
  @@index([runId])
  @@index([status])
}

model Event {
  id         BigInt     @id @default(autoincrement())
  type       String
  actorType  ActorType
  actorId    String?
  orgId      String?
  projectId  String?
  runId      String?
  runStepId  String?
  payload    Json
  org        Organization? @relation(fields: [orgId], references: [id])
  run        Run?          @relation(fields: [runId], references: [id])
  createdAt  DateTime   @default(now())
  @@index([runId, createdAt])
  @@index([projectId, createdAt])
  @@index([type, createdAt])
}

model AuditLog {
  id          BigInt     @id @default(autoincrement())
  orgId       String?
  actorUserId String?
  action      String
  targetType  String
  targetId    String
  ip          String?
  meta        Json?
  org         Organization? @relation(fields: [orgId], references: [id])
  createdAt   DateTime   @default(now())
  @@index([orgId, createdAt])
  @@index([action, createdAt])
}

model Embedding {
  id          String     @id @default(cuid())
  projectId   String
  sourceType  SourceType
  sourceId    String
  model       String
  dim         Int
  contentHash String
  embedding   Unsupported("vector(1536)")
  project     Project    @relation(fields: [projectId], references: [id])
  createdAt   DateTime   @default(now())
  updatedAt   DateTime   @updatedAt
  @@unique([projectId, sourceType, sourceId, model])
  @@index([projectId, sourceType])
}
```

## 9. Indexing strategy (summary)

| Pattern | Where | Why |
|---|---|---|
| Every FK used in a filter | all tables | avoid seq scans on joins/scoping |
| Composite `[parent, createdAt]` | messages, runs, events | ordered timeline/feed fetch |
| `[projectId, status]` | runs | reviewer/dashboard queues |
| `@@unique` natural keys | slugs, `[key,version]`, membership, etc. | integrity + upsert targets |
| HNSW on vector | embeddings | ANN similarity (Level 8) |
| GIN on jsonb (as needed) | events.payload | payload key queries |

**Deferred:** table partitioning of `events` by time, and PgBouncer pooling — both Level 15
scaling items, triggered by ADR-0002's exit conditions.

## 10. Data lifecycle & retention

- **Append-only:** `events`, `audit_logs`, `prompts` (by version), `messages`. Never mutated.
- **Soft delete:** org/project/repository/agent/conversation (via `deletedAt`).
- **Retention:** `events` may be down-sampled/archived after N days (config); `audit_logs`
  retained longer for compliance. Policy is set in Level 13/15, not hard-coded here.
- **Backups:** `pg_dump` on a schedule (Level 15); pgvector data is included automatically.

## 11. Open questions

| # | Question | Resolved in |
|---|---|---|
| DB1 | Embedding dimension: fixed 1536 vs per-model tables for mixed dims? | Level 8 |
| DB2 | Partition `events` from day one, or defer until volume warrants? | Level 13/15 |
| DB3 | Encrypt `integrations.encryptedToken` app-side vs pgcrypto? | Auth/GitHub milestone |

## 12. Changelog

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-07-01 | Initial draft: schema ownership decision (T1), conventions, 19-table model, ER diagram, enums, per-table specs, full Prisma schema, pgvector index SQL, indexing & retention strategy. |
