# Milestone 26 — Knowledge Graph UI

| | |
|---|---|
| **Milestone** | 26 — Knowledge Graph UI |
| **Status** | Implemented |
| **Estimated effort** | 3 days |
| **Depends on** | [13](13-graph-traversals.md) |
| **Levels referenced** | [10](../architecture/level-10-knowledge-graph.md §6), [15](../architecture/level-15-frontend.md) |

> A **Graph** tab that makes the code knowledge graph explorable: an overview (counts + hottest
> functions), search, an interactive **neighborhood** view (callers ↔ focus ↔ callees), and a
> **blast-radius** view (everything that transitively calls a function, by distance). Read-only —
> it consumes the M13 traversal API; no new backend.

---

## 1. Goal
- Turn the M13 graph read endpoints into a usable explorer inside a project.
- Let a user search for a function/file, focus it, walk its callers/callees by clicking, and see the
  blast radius (impact) of changing it at a chosen depth.

## 2. Design decisions
- **D1 — Frontend-only.** M13 already exposes `search / callers / callees / impact / overview`
  (project-scoped, cached). M26 adds only the web surface + API hooks; the gateway/ai-engine are
  untouched.
- **D2 — Dependency-free SVG renderer (Cytoscape deferred).** The roadmap named Cytoscape, but the
  offline/dev environment can't reliably pull new npm packages, and the graph views here are small,
  bounded neighborhoods (callers/callees of one node; impact capped by depth ≤ 5). A hand-rolled SVG
  layout keeps the stack installable with zero new dependencies and is fast for these sizes. Swapping
  in Cytoscape for large free-form exploration is a clean follow-up (the API + node model don't
  change).
- **D3 — Click-to-focus navigation.** Every node (search result, top function, caller, callee,
  impacted function) is clickable and becomes the new focus, so exploration is a sequence of cheap,
  cached traversals rather than one giant graph.
- **D4 — Two explicit modes.** *Neighborhood* (direct callers + callees of the focus) and
  *Blast radius* (transitive callers within depth `d`, grouped by hop distance). Impact returns the
  set of functions that reach the focus — i.e. what a change to it could break.
- **D5 — Bounded rendering.** Per column/group the canvas shows the first N nodes with a "+more"
  affordance, so a hot function with hundreds of callers stays legible (the full list is still in the
  side panel).

## 3. Functional requirements
- FR-1 Overview: files/functions/calls counts + top-10 functions by caller count (each clickable).
- FR-2 Search (`q`) lists matching functions + files; selecting a function focuses it.
- FR-3 Neighborhood view: focus node with its callers on one side and callees on the other, edges
  drawn; clicking any neighbor re-focuses.
- FR-4 Blast-radius view: impacted functions grouped by distance (1..depth) with a depth selector
  (1–5); clicking any node re-focuses.
- FR-5 Graceful states: empty graph (nothing synced) → hint to sync the repo; upstream error →
  message; loading spinners.

## 4. Non-functional requirements
- No new dependencies. Web typecheck + lint + build clean. `signatureId`s are URL-encoded in paths.

## 5. Files to create / change
**web:** `api/types.ts` (graph node/result types), `api/graph.ts` (hooks),
`pages/project/GraphPage.tsx` (overview + search + SVG explorer + blast radius), `App.tsx` (route),
`styles.css` (graph styles). **docs:** this file + roadmap.

## 6. Database changes
None.

## 7. Backend
None — reuses `GET /projects/:projectId/graph/{search,overview,functions/:sig/(callers|callees|impact)}`
(M13).

## 8. Frontend
`GraphPage` holds `{ focus, mode, depth, query }`. Overview + search drive selection; the focus feeds
callers/callees (neighborhood) or impact (blast radius). `GraphCanvas` lays out nodes in columns and
draws edges in SVG; nodes are buttons that set the focus.

## 9. AI
None.

## 10. Acceptance criteria
- [x] Overview shows counts + clickable top functions.
- [x] Search focuses a function; neighborhood shows callers/callees; clicking a neighbor re-focuses.
- [x] Blast radius shows impacted functions by distance with a working depth selector.
- [x] Empty/upstream/loading states render sensibly.

## 11. Manual testing
Sync a repo's graph (Repositories tab / M12), open a project's **Graph** tab, search a function,
explore neighbors, switch to Blast radius and change depth.

## 12. Definition of Done
- [x] Web typecheck + lint + build green. No new dependencies.
- [x] Roadmap updated.

## 13. Rollback
Restore the `ComingSoon` Graph stub in `App.tsx` and remove `api/graph.ts` + `GraphPage.tsx` + styles.
