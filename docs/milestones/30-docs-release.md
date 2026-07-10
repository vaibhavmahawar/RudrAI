# Milestone 30 — Docs & Release

| | |
|---|---|
| **Milestone** | 30 — Docs & Release |
| **Status** | Implemented |
| **Estimated effort** | 2 days |
| **Depends on** | [29](29-hardening.md) |
| **Levels / ADRs** | Level 1 (vision), all ADRs |

> The v0.1.0 cut: a real front-door **README**, an **ADR sweep** (review the set + capture the one
> decision that was implied but undocumented), and **release notes** covering everything built across
> Milestones 0–29. No product code changes.

---

## 1. Goal
- Make the repo self-explanatory to a new reader/evaluator and mark a coherent **v0.1.0** release.

## 2. Design decisions
- **D1 — README is the front door.** One root `README.md` that states what Rudra AI is, shows the
  architecture and stack, and gives copy-paste dev **and** prod-lite quickstarts, plus a map into the
  Levels / ADRs / milestone docs.
- **D2 — ADR sweep, not ADR spam.** The existing ADRs (0001–0006) were reviewed and remain Accepted.
  One decision surfaced during the build was implied but undocumented — TS services running from
  source under `tsx` in v1 images (M28) — so it is captured as **ADR-0007** and added to the index.
- **D3 — Release notes + CHANGELOG.** A Keep-a-Changelog `CHANGELOG.md` entry for `0.1.0` plus a
  narrative `docs/releases/v0.1.0.md` that groups the delivered milestones by track and states the
  known limitations honestly (deferred work, offline/mock defaults).
- **D4 — Version already 0.1.0.** All packages are `0.1.0`; this milestone ratifies that as the tag
  rather than bumping.

## 3. Functional requirements
- FR-1 Root README with overview, features, architecture, stack, dev + prod quickstart, repo layout,
  docs map, status, and limitations.
- FR-2 ADR index current; ADR-0007 added.
- FR-3 `CHANGELOG.md` + `docs/releases/v0.1.0.md` describing the v0.1.0 scope and known gaps.
- FR-4 Milestone roadmap shows 0–30 built.

## 4. Non-functional requirements
- Docs only; no code/schema changes. Internal links resolve.

## 5. Files to create / change
`README.md`, `CHANGELOG.md`, `docs/releases/v0.1.0.md`, `docs/adr/ADR-0007-tsx-runtime.md`,
`docs/adr/README.md`, `docs/milestones/README.md`, this file.

## 6–9. Database / Backend / Frontend / AI
None.

## 10. Acceptance criteria
- [x] README covers overview → quickstart → docs map → status/limitations.
- [x] ADR set reviewed; ADR-0007 added and indexed.
- [x] CHANGELOG + v0.1.0 release notes present; roadmap fully built.

## 11. Manual testing
Read the README top-to-bottom; follow the dev quickstart; click through the docs-map links.

## 12. Definition of Done
- [x] Docs land; links resolve; roadmap Status table shows 0–30 built.

## 13. Rollback
Pure docs; delete the added files to revert.
