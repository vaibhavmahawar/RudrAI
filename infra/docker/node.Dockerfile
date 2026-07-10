# Shared runtime image for the TypeScript services (api-gateway, mcp-runtime) and the one-shot
# Prisma migrate job (Milestone 28). The `command` is overridden per service in compose.prod.yml.
#
# Why run under `tsx` instead of `node dist/…`: the workspace packages (@rudra/db, @rudra/shared,
# @rudra/events) export TS source (package.json `exports → ./src/index.ts`), so a compiled entry
# can't resolve them without repackaging every package. `tsx` transpiles on the fly — simplest,
# robust choice for the single-node v1 target (ADR-0006).
#
# Debian slim (not alpine) avoids musl/Prisma-engine + native-module (argon2) friction.
FROM node:20-bookworm-slim

ENV PNPM_HOME=/pnpm \
    PATH="/pnpm:$PATH" \
    NODE_ENV=production

# openssl → Prisma query engine; build toolchain → native deps (argon2) if no prebuilt binary.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

RUN corepack enable
WORKDIR /app

# Install the whole workspace with the frozen lockfile. Dev deps are kept on purpose: `tsx` and
# `prisma` live in devDependencies and are needed at runtime / migrate time.
COPY . .
RUN pnpm install --frozen-lockfile

# Generate the Prisma client for @rudra/db (no DB connection required). Call prisma directly to
# skip the dotenv wrapper in the package script (there is no .env inside the image).
RUN pnpm --filter @rudra/db exec prisma generate --schema schema.prisma

# Overridden in compose; sensible default = the gateway.
CMD ["pnpm", "--filter", "@rudra/api-gateway", "exec", "tsx", "src/server.ts"]
