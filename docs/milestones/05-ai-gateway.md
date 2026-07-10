# Milestone 5 — AI Gateway

| | |
|---|---|
| **Milestone** | 5 — AI Gateway |
| **Status** | Implemented |
| **Estimated effort** | 2–3 days |
| **Depends on** | [Milestone 3](03-projects.md) |
| **Levels referenced** | [2](../architecture/level-2-architecture.md), [3](../architecture/level-3-tech-stack.md), [6](../api/level-6-api-contracts.md), [8](../architecture/level-8-ai.md), [13](../architecture/level-13-observability.md), [14](../architecture/level-14-testing.md) |

> Stand up the **model layer**: one `ModelProvider` interface with OpenAI, Anthropic, local
> (OpenAI-compatible), and an offline **Mock** provider behind a registry, plus the first
> authenticated **TS↔Py internal seam** (`X-Internal-Token`). This is the backbone every later
> AI milestone (prompts, conversations, memory, roles) builds on. It must run and demo **offline**
> via the Mock provider — no API keys required.

---

## 1. Goal
- `ai-engine` exposes `POST /internal/models/complete` and `GET /internal/models`, guarded by
  `X-Internal-Token` (Level 6 §6).
- Provider access goes through **one interface** (`ModelProvider`); the concrete provider is
  chosen by model name via a **registry** (Level 8 §2) — config, never code.
- `api-gateway` gains an injectable `AiEngineClient` that sends the internal token; readiness
  reports ai-engine reachability without failing when it is down (it is a separate process).

## 2. Functional requirements
- FR-1 `ModelProvider` interface: `complete(model, messages, opts) → Completion`, `embed(texts)`.
- FR-2 Implementations: `OpenAIProvider`, `AnthropicProvider`, `LocalProvider`, `MockProvider`.
- FR-3 `ProviderRegistry.resolve(model)` maps a model id to a provider (prefix rules); only
  providers whose credentials are configured are registered; **Mock is always available**.
- FR-4 `POST /internal/models/complete` → `{ model, content, usage, finishReason, provider }`.
- FR-5 `GET /internal/models` → configured providers + default; used by the gateway seam check.
- FR-6 Every `/internal/models/*` request requires a valid `X-Internal-Token` (401 otherwise);
  `/internal/health` + `/internal/ready` stay unauthenticated for container probes.
- FR-7 `api-gateway` `/ready` includes `aiEngine: "ok" | "unreachable"` (non-fatal).

## 3. Non-functional requirements
- **Offline-first:** all tests use `MockProvider`; no network, no keys.
- **Secrets:** provider keys come only from env; never logged or returned.
- **Timeouts:** provider HTTP calls and the gateway→ai-engine call use explicit timeouts.
- **Contracts:** shapes documented in `openapi.internal.yaml` §models.

## 4. Files to create / change
**ai-engine (Python):**
- `app/models/base.py` — `Message`, `Usage`, `Completion`, `ModelProvider`, errors.
- `app/models/mock.py`, `openai_provider.py`, `anthropic_provider.py`, `local_provider.py`.
- `app/models/registry.py` — `build_registry(settings)`, prefix resolution.
- `app/core/security.py` — `require_internal_token` dependency.
- `app/api/internal.py` — models router (token-guarded).
- `app/main.py` — mount router; keep health/ready open. `pyproject.toml` — add `httpx`.
- `tests/test_models.py`, `tests/test_internal_auth.py`.

**api-gateway (TS):**
- `src/config/env.ts` — `AI_ENGINE_URL` (default `http://localhost:8000`).
- `src/lib/ai-engine.client.ts` — `AiEngineClient` + `HttpAiEngineClient` (injectable `fetch`).
- `src/app.ts` — `AppDeps.aiEngine`; `/ready` soft check. `src/server.ts` — real client.
- `src/lib/ai-engine.client.test.ts`.

**Contracts / env:** `openapi.internal.yaml` (+ `/models/complete`, `/models`); `.env`,
`.env.example` (`AI_ENGINE_URL`).

## 5. Database changes
None. (Prompt/run/embedding tables arrive in M6–M8.)

## 6. Provider selection (prefix rules)
| Model prefix | Provider |
|---|---|
| `mock*` | Mock (always available) |
| `gpt`, `o1`, `chatgpt`, `text-embedding` | OpenAI |
| `claude` | Anthropic |
| `local/`, `ollama/` | Local (OpenAI-compatible) |
| _anything else_ | the configured **default** (Mock unless overridden) |

If the resolved provider's credentials are not configured → `ProviderNotConfigured` (HTTP 400).

## 7. The internal seam
`X-Internal-Token` is a shared secret in the root `.env`, validated at boot by every service
(Level 2 §AuthZ). The gateway attaches it on every internal call; ai-engine compares with
`hmac.compare_digest`. Network isolation (Compose) is the second layer; the token is the first.

## 8. Acceptance criteria
- [ ] `POST /internal/models/complete` with `model: "mock-1"` returns a deterministic completion.
- [ ] Missing/invalid `X-Internal-Token` on `/internal/models/*` → `401`.
- [ ] `GET /internal/models` lists `mock` (and any configured hosted providers) + default.
- [ ] Requesting a model whose provider is unconfigured → `400 ProviderNotConfigured`.
- [ ] Gateway `/ready` shows `aiEngine: ok` when ai-engine is up, `unreachable` when down (still 200).

## 9. Definition of Done
- [ ] Acceptance criteria met; pytest (models + auth) green; TS client test green.
- [ ] ruff + mypy clean (ai-engine); typecheck + lint clean (api-gateway).
- [ ] `openapi.internal.yaml` updated.

## 10. Rollback
Code-only; no schema. Remove the router + client; health/ready are unchanged.
