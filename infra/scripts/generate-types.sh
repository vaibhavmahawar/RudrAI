#!/usr/bin/env bash
# Regenerate shared types from the OpenAPI contracts (ADR-0001; Level 6 §7).
#  - TypeScript types  <- openapi-typescript
#  - Pydantic models   <- datamodel-code-generator
# CI runs this and fails on drift (uncommitted changes).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CONTRACTS="$ROOT/packages/api-contracts"

echo "==> Generating TS types from OpenAPI (public + internal)"
# Requires: pnpm dlx openapi-typescript (added as a dep in the AI Gateway milestone)
if command -v pnpm >/dev/null 2>&1; then
  pnpm dlx openapi-typescript "$CONTRACTS/openapi.public.yaml" \
    -o "$ROOT/apps/web/src/api/generated/public.d.ts" || true
  pnpm dlx openapi-typescript "$CONTRACTS/openapi.internal.yaml" \
    -o "$ROOT/packages/shared/src/generated/internal.d.ts" || true
else
  echo "pnpm not found; skipping TS generation"
fi

echo "==> Generating Pydantic models from OpenAPI (internal)"
if command -v uv >/dev/null 2>&1; then
  uv run --with datamodel-code-generator datamodel-codegen \
    --input "$CONTRACTS/openapi.internal.yaml" --input-file-type openapi \
    --output "$ROOT/apps/ai-engine/app/contracts/generated.py" || true
else
  echo "uv not found; skipping Pydantic generation"
fi

echo "==> Done. (Empty specs produce empty/no output at Milestone 0.)"
