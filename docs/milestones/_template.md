# Milestone NN — <Title>

| | |
|---|---|
| **Milestone** | NN — <Title> |
| **Status** | Not started / In progress / Done |
| **Estimated effort** | 2–4 days |
| **Depends on** | Milestone(s) … |
| **Levels referenced** | e.g. Level 5, Level 6 |

> One-paragraph statement of what this milestone delivers and why it matters now.

---

## 1. Goal
Exactly what we're building, in 2–4 sentences. The single sentence a reviewer could use to
judge "is this milestone done?"

## 2. Functional requirements
- FR-1 …
- FR-2 …
(Enumerated, testable capabilities.)

## 3. Non-functional requirements
- **Performance:** budgets (latency/throughput).
- **Security:** authz, validation, secrets.
- **Scalability / reliability:** what must not break.
- **Observability:** which events/logs are emitted (Level 13).

## 4. Folder changes
Which folders are created/modified (reference Level 4 paths).

## 5. Files to create
Explicit list of files with a one-line purpose each.

## 6. Database changes
Tables/columns/indexes added or altered (reference Level 5). Migration name.

## 7. Backend
Routes → controllers → services → repositories (Level 4 §4 five-file contract) and/or
ai-engine / mcp-runtime modules. Contracts reference Level 6.

## 8. Frontend
Pages, components, hooks, state (Level 7). Skip if none.

## 9. AI
Prompts, context, memory, tools (Level 8/11). Skip if none.

## 10. Acceptance criteria
Objective, checkable statements. "Done" = all true.
- [ ] AC-1 …
- [ ] AC-2 …

## 11. Manual testing
Exact steps to click/run to verify by hand.

## 12. Coding-agent prompt
A ready-to-paste prompt for Claude/Cursor/Codex, including: scope boundaries, architecture
rules to obey (link the Levels/ADRs), coding standards, files to touch, and expected outputs.

---

## 13. Definition of Done (checklist)
- [ ] Acceptance criteria met
- [ ] Unit + integration tests green (Level 14); e2e if user-facing
- [ ] Lint + type-check + contract-drift check pass (Level 14 §7)
- [ ] Events/audit emitted per Level 13
- [ ] Docs updated (this milestone + any affected Level)
- [ ] No secrets committed; config via env

## 14. Rollback / migration notes
How to revert safely (migration down path, feature flag, data implications).
