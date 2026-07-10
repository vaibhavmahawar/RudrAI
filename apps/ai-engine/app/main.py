"""ai-engine FastAPI entrypoint (internal-only).

Milestone 5 adds the model gateway: `ModelProvider` + registry and the token-guarded internal
seam under `/internal/models`. Agents, embeddings, and evaluation (Levels 8/11/14) arrive later.
"""

from __future__ import annotations

from fastapi import FastAPI

from app.api.agents import router as agents_router
from app.api.embeddings import router as embeddings_router
from app.api.evaluations import router as evaluations_router
from app.api.graph import router as graph_router
from app.api.internal import router as models_router
from app.api.prompts import router as prompts_router
from app.api.stacks import router as stacks_router
from app.core.config import get_settings

app = FastAPI(title="Rudra AI — ai-engine", version="0.1.0")

app.include_router(models_router)
app.include_router(prompts_router)
app.include_router(embeddings_router)
app.include_router(graph_router)
app.include_router(agents_router)
app.include_router(evaluations_router)
app.include_router(stacks_router)


@app.get("/internal/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "ai-engine"}


@app.get("/internal/ready")
async def ready() -> dict[str, str]:
    # Dependency checks (Postgres/Redis/Neo4j) are added when those clients exist (Level 13 §7).
    _ = get_settings()
    return {"status": "ok"}
