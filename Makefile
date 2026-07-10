.DEFAULT_GOAL := help
# --env-file .env is required: with `-f infra/compose/...`, Compose's project
# directory becomes infra/compose/, so it will NOT auto-load the repo-root .env.
COMPOSE_DEPS := --env-file .env -f infra/compose/compose.deps.yml
# Production-lite full stack (Milestone 28). Requires a filled-in .env.prod at the repo root.
COMPOSE_PROD := --env-file .env.prod -f infra/compose/compose.prod.yml

.PHONY: help install up down logs migrate dev dev-ai lint typecheck test gen-types clean \
	prod-build prod-up prod-down prod-logs prod-ps prod-migrate

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

install: ## Install all workspace dependencies
	corepack enable && pnpm install

up: ## Start local dependencies (Postgres, Redis, Neo4j)
	docker compose $(COMPOSE_DEPS) up -d
	@echo "Waiting for services to be healthy..."
	docker compose $(COMPOSE_DEPS) ps

down: ## Stop local dependencies (add -v manually to wipe volumes)
	docker compose $(COMPOSE_DEPS) down

logs: ## Tail dependency logs
	docker compose $(COMPOSE_DEPS) logs -f

migrate: ## Apply Prisma migrations
	pnpm --filter @rudra/db run migrate

dev: ## Run the TypeScript apps in dev mode (web, api-gateway, mcp-runtime)
	pnpm dev

dev-ai: ## Run the Python ai-engine (separate process; needs `uv sync` first)
	cd apps/ai-engine && uv run uvicorn app.main:app --reload --port $${AI_ENGINE_PORT:-8000}

lint: ## Lint all packages
	pnpm lint

typecheck: ## Type-check all packages
	pnpm typecheck

test: ## Run all tests
	pnpm test

gen-types: ## Regenerate types from OpenAPI contracts
	pnpm gen:types

clean: ## Remove build artifacts and node_modules
	pnpm -r exec rm -rf dist node_modules && rm -rf node_modules

# ---- Production-lite (Docker Compose full stack, Milestone 28) ----

prod-build: ## Build all production images
	docker compose $(COMPOSE_PROD) build

prod-up: ## Start the full production-lite stack (detached)
	docker compose $(COMPOSE_PROD) up -d
	docker compose $(COMPOSE_PROD) ps

prod-down: ## Stop the production-lite stack (add -v manually to wipe volumes)
	docker compose $(COMPOSE_PROD) down

prod-logs: ## Tail production stack logs
	docker compose $(COMPOSE_PROD) logs -f

prod-ps: ## Show production stack status
	docker compose $(COMPOSE_PROD) ps

prod-migrate: ## Run Prisma migrate deploy against the production database
	docker compose $(COMPOSE_PROD) run --rm migrate
