# ADR-0007 — TypeScript services run from source under `tsx` in v1 images

- **Status:** Accepted
- **Date:** 2026-07-02
- **Deciders:** Core team
- **Related:** [ADR-0001](ADR-0001-polyglot-backend.md) (polyglot backend), [ADR-0006](ADR-0006-docker-compose.md) (Docker Compose); Milestone 28; Level 2 driver D3 (self-hostable, minimal ceremony)

## Context

The monorepo's shared workspace packages (`@rudra/db`, `@rudra/shared`, `@rudra/events`) export
**TypeScript source** — their `package.json` `exports`/`main` point at `./src/index.ts`, not a
compiled `dist`. This is deliberate: it keeps the dev loop (via `tsx`) simple and avoids a build
step + path rewiring for every internal package.

The consequence surfaces at packaging time (Milestone 28): a plain `node dist/server.js` in a
container **cannot resolve** those imports, because Node can't execute the `.ts` entry points the
packages advertise. We needed a way to run `api-gateway` and `mcp-runtime` in production images
without first re-architecting every package's build and exports.

## Decision

- **Run the TypeScript services from source under [`tsx`](https://tsx.is)** in the v1 container
  images (`pnpm --filter <app> exec tsx src/server.ts`). `tsx` transpiles TS (including the
  workspace source deps) on the fly.
- The shared Node image installs the full workspace (dev deps included, since `tsx` lives there) and
  generates the Prisma client at build time.
- The Python `ai-engine` is unaffected (it runs `uvicorn` directly).

## Alternatives considered

| Option | Why rejected (for v1) |
|--------|-----------------------|
| **Compile every package to `dist` + repoint all `exports`** | Correct long-term, but touches every workspace package and its consumers; disproportionate for a single-node v1 and risks subtle ESM/`.js`-extension resolution bugs. |
| **Bundle each service (esbuild/tsup) into a single JS file** | Fast runtime, small images, but adds a bundler + config to maintain and complicates Prisma engine/native-module (`argon2`) handling. Deferred. |
| **`ts-node`** | Heavier and slower than `tsx`, and historically fussier with ESM. |

## Consequences

**Positive**
- Images build and run today with no changes to any package's build/exports.
- Dev and prod execute the *same* source, eliminating a class of compile-vs-run drift.

**Negative / costs**
- Slightly higher cold-start and memory (on-the-fly transpile) vs. precompiled/bundled code.
- Dev dependencies (`tsx`, `typescript`) ship in the runtime image, enlarging it.
- No tree-shaking/minification of server code.

## When this stops being enough

- Cold-start or memory budgets tighten (many instances, serverless-style) → **bundle** the services
  (esbuild/tsup) or compile packages to `dist` and run plain `node`.
- Security/footprint review requires dev deps out of production images → move to a compiled artifact
  + `pnpm deploy --prod` runtime.
