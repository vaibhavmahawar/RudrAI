# Edge image (Milestone 28): builds the SPA, then serves it + reverse-proxies /api via Caddy
# (automatic TLS). This is the only container that publishes ports. Build context is the repo root.
FROM node:20-bookworm-slim AS build

ENV PNPM_HOME=/pnpm PATH="/pnpm:$PATH"
RUN corepack enable
WORKDIR /app

COPY . .
RUN pnpm install --frozen-lockfile
# Same-origin API: VITE_API_BASE_URL is left unset so the client defaults to /api/v1 (proxied here).
RUN pnpm --filter @rudra/web build

FROM caddy:2-alpine
COPY infra/compose/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/web/dist /srv
EXPOSE 80 443
