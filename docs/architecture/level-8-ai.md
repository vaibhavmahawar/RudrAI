# Level 8 — AI

| | |
|---|---|
| **Product** | Rudra AI — *Autonomous Engineering Platform* |
| **Document** | Level 8 — AI |
| **Status** | Draft |
| **Version** | 0.1 |
| **Last updated** | 2026-07-01 |
| **Depends on** | [Level 2](level-2-architecture.md), [Level 3](level-3-tech-stack.md), [Level 5](../db/level-5-database-design.md), [Level 6](../api/level-6-api-contracts.md) |
| **Consumed by** | [Level 9 (MCP)](level-9-mcp-runtime.md), [Level 10 (Graph)](level-10-knowledge-graph.md), [Level 11 (Roles)](level-11-multi-agent.md), [Level 14 (Testing)](level-14-testing.md) |

> **Purpose.** This is where most AI projects fail: unversioned prompts, ad-hoc context, no
> memory discipline, opaque tool selection, and no retry policy. Level 8 specifies all of it
> for `ai-engine`. It resolves **Q3** (embedding refresh), **Q4** (providers), **T4** (local
> runtime), and **DB1** (embedding dims).

---

## 1. Resolved decisions

| Q | Decision | Rationale |
|---|---|---|
| **Q4** — providers at launch | Provider-agnostic; ship with **Anthropic** + **OpenAI** (hosted) and **local via OpenAI-compatible endpoint** | Honors self-host (P3) while using best hosted models; all behind one interface. |
| **T4** — local runtime | **Ollama** as the default self-host path (vLLM documented as the perf alternative) | Ollama is the simplest single-node, Compose-friendly option (D3). |
| **DB1** — embedding dims | **One model, fixed `vector(1536)` at launch** (`text-embedding-3-small`-class); per-model tables deferred | Avoids mixed-dim complexity now; ADR-0005 exit covers scale. |
| **Q3** — embedding refresh | Event-driven re-embedding keyed on `contentHash` (see §5) | No stale vectors, no needless recompute. |

## 2. The Model Provider abstraction

All model access goes through **one interface** in `app/models/`; switching provider/model is
config, never code (Level 2 §6).

```text
ModelProvider (interface)
  complete(messages, tools?, opts) -> stream | message
  embed(texts) -> vectors
Implementations: OpenAIProvider · AnthropicProvider · LocalProvider(Ollama, OpenAI-compatible)
Selection: per-agent `model` field (Level 5 agents.model) resolves to a provider via a registry.
```

Cross-cutting at this layer (every call): **timeout**, **retry with backoff** (§7),
**token/cost accounting**, and **event emission** (`PromptSent`, `ModelReturned` — Level 13).
Cost is computed from provider pricing tables in config and written to `run_steps.cost` /
`runs.totalCost`.

## 3. Prompt system (how prompts are written)

**Prompts are versioned data, not code.** They live in the `prompts` table (Level 5) and as
templates in `app/prompts/`; the *active version used per step* is recorded in
`run_steps.promptId` so the timeline shows the exact prompt.

**Anatomy of a prompt template:**
```text
key:        "backend.implement"        # stable identifier
version:    4                          # append-only; edits create a new version
roleType:   BACKEND                    # optional binding
variables:  [requirement, plan, graphContext, memoryContext, conventions]
sections:
  - SYSTEM:   role charter + hard rules (Level 11) + output contract
  - CONTEXT:  injected graph + memory + conventions (§4)
  - TASK:     the specific instruction + input
  - OUTPUT:   required structured format (JSON schema / diff / file list)
```

**Authoring rules (normative):**
- Every prompt declares an **explicit output contract** (a JSON schema or a delimited format)
  so outputs are parseable and evaluable (Level 14).
- **No secrets, no PII** in templates; only variables.
- Prompts are **idempotent to render**: same variables → same string (enables caching + eval).
- Changes are **new versions**; the previous version is never mutated (audit + reproducibility).

## 4. Context construction (the heart of quality)

For each step, `ai-engine` builds context deterministically and within a token budget:

```mermaid
flowchart LR
    Req["Requirement + plan"] --> B["Context Builder"]
    KG["Neo4j: structural context\n(relevant files/functions/APIs)"] --> B
    MEM["pgvector: semantic memory\n(top-k similar code/docs/history)"] --> B
    CONV["Project conventions\n(coding standards, ADRs)"] --> B
    B --> BUD["Token budgeter\n(truncate/rank by relevance)"]
    BUD --> P["Rendered prompt"]
```

**Order of assembly + budgeting:** system/charter (fixed) → task (fixed) → structural graph
context (Level 10 query scoped to the touched entities) → semantic memory (top-k, §5) →
conventions. When over budget, **drop lowest-ranked memory chunks first**, never the
system/charter or task. The exact budget per role is in Level 11.

**Provenance:** every injected chunk carries its `sourceType`/`sourceId` so the timeline's
inspector can show "context used" and evals can check grounding.

## 5. Memory (semantic, pgvector)

**What gets embedded (Level 5 `embeddings`, ADR-0005):** code (functions/files), API specs &
docs, conversation history. **Never:** secrets, transient tokens.

**Write path (Q3 resolved):**
1. A source changes (repo sync, doc edit, message finalized) → an **embedding job** is
   enqueued (BullMQ, Level 9/3).
2. The job computes `contentHash`; if unchanged vs the stored row → **skip** (no recompute).
3. If new/changed → embed via `ModelProvider.embed` → **upsert** on
   `(projectId, sourceType, sourceId, model)`; stale rows are overwritten, not duplicated.

**Read path (retrieval):** `search(projectId, query, sourceType?, k)` → embed the query →
HNSW ANN (cosine) → return top-k with scores + snippets (Level 6 `/search`). Retrieval is
**project-scoped** (tenancy) and used both by the Context Builder and the UI search.

**Refresh cadence:** code on repo sync; docs on change; messages on finalize — all
event-driven, none on a timer. Re-embedding is idempotent via `contentHash`.

## 6. Tool selection (how roles choose tools)

- Each role has an **allowlist** of tools (Level 5 `agents.config`, enforced by MCP in
  Level 9). The model may only select from tools it is permitted.
- Tool schemas are fetched from `mcp-runtime` (`GET /internal/tools`) and passed to the model
  as function/tool definitions.
- Selection is **model-driven within the allowlist**: the model proposes a tool + arguments;
  `ai-engine` validates arguments against the tool schema before dispatch; invalid →
  self-correct once, then fail the step.
- **Least privilege:** if a role doesn't need a tool, it isn't in the allowlist — the model
  can't call it even if it wants to.

## 7. Planning loop & retries

**Planning (the run state machine):**
```mermaid
flowchart TD
    P["Planner decomposes requirement → ordered plan of role steps"] --> L{"next step?"}
    L -->|yes| S["Run role step: build context → model → (tools) → output"]
    S --> E["Evaluate step output (Level 14 gate)"]
    E -->|pass| N["Persist step + events; advance"]
    E -->|fail & retries left| S
    E -->|fail & no retries| F["Mark run FAILED / escalate"]
    N --> L
    L -->|no| G{"needs human approval?"}
    G -->|yes| A["AWAITING_APPROVAL (pause)"]
    G -->|no| C["COMPLETED"]
```

**Retry policy (normative):**
| Failure | Policy |
|---|---|
| Provider 429 / 5xx / timeout | Exponential backoff (e.g. 1s,2s,4s), max 3 attempts, jitter |
| Malformed model output (fails output contract) | 1 self-correction retry with the parser error injected, then fail step |
| Tool error (from MCP) | Bounded retries only for idempotent tools; non-idempotent → surface + let role decide |
| Eval-gate failure | Retry the step up to the role's configured `maxRetries`; then FAILED/escalate |

All attempts emit events (idempotent by `runStepId` + attempt number) so the timeline shows
retries honestly.

## 8. Determinism, cost & safety controls

- **Temperature** per role (Level 5 `agents.temperature`); low for code, higher for ideation.
- **Token/cost budget** per run; exceeding → pause for approval or fail (config).
- **Prompt-injection defense:** tool outputs and retrieved content are clearly delimited and
  labeled "untrusted"; the system prompt instructs the model to treat them as data, not
  instructions. Consequential tools still require human approval (P4/Level 11).
- **Grounding:** roles must cite the context chunks they relied on (checked by evals).

## 9. Open questions

| # | Question | Resolved in |
|---|---|---|
| AI1 | Prompt caching (provider-side) to cut cost on repeated system prompts? | perf milestone |
| AI2 | Re-ranking retrieved chunks with a cross-encoder before injection? | later |
| AI3 | Multi-model routing (cheap model for planning, strong for code)? | Level 11 |

## 10. Changelog

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-07-01 | Initial draft: provider abstraction; versioned prompt system; deterministic context builder; memory read/write with contentHash refresh; tool selection under allowlists; planning state machine + retry policy; cost/safety controls. Resolves Q3, Q4, T4, DB1. |
