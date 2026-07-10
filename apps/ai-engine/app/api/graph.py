"""Internal knowledge-graph sync route (Level 6 §6, Level 10 §5). Token-guarded.

`POST /internal/graph/sync` parses the project's workspace tree and upserts the code graph into
Neo4j, returning a summary. The gateway owns the public trigger + `GraphUpdated` event (M12).
The Neo4j store is imported lazily so `app.main` loads without the driver in offline test runs.
"""

from __future__ import annotations

import os
from collections.abc import Callable
from typing import Any, TypeVar

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from app.core.config import Settings, get_settings
from app.core.security import require_internal_token
from app.graph.sync import GraphSyncService

T = TypeVar("T")

router = APIRouter(
    prefix="/internal/graph",
    tags=["graph"],
    dependencies=[Depends(require_internal_token)],
)


class SyncRequest(BaseModel):
    # snake_case wire shape (the internal seam convention, cf. `max_tokens` on /models/complete).
    project_id: str = Field(min_length=1)
    repository_id: str = Field(min_length=1)
    repository_name: str = ""
    default_branch: str = "main"
    root_path: str | None = None


class SyncResponse(BaseModel):
    files_scanned: int
    files_changed: int
    files_deleted: int
    functions_upserted: int


def _resolve_root(settings: Settings, req: SyncRequest) -> str:
    if req.root_path:
        return req.root_path
    return os.path.join(settings.workspace_root, req.project_id)


@router.post("/sync", response_model=SyncResponse)
async def sync_graph(req: SyncRequest) -> SyncResponse:
    settings = get_settings()
    root = _resolve_root(settings, req)
    if not os.path.isdir(root):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Workspace not found for this project (nothing to sync).",
        )

    # Lazy import keeps the neo4j driver out of app import / offline tests.
    from app.graph.neo4j_store import Neo4jGraphStore

    def _run() -> dict[str, int]:
        with Neo4jGraphStore.from_settings(settings) as store:
            summary = GraphSyncService(store).sync(
                project_id=req.project_id,
                repository_id=req.repository_id,
                root_path=root,
                repository_name=req.repository_name,
                default_branch=req.default_branch,
            )
        return summary.as_dict()

    result = await run_in_threadpool(_run)
    return SyncResponse(
        files_scanned=result["filesScanned"],
        files_changed=result["filesChanged"],
        files_deleted=result["filesDeleted"],
        functions_upserted=result["functionsUpserted"],
    )


# ---- Read traversals (Level 10 §6, M13). Client-ready camelCase JSON, cached by the gateway. ----


async def _read(fn: Callable[[Any], T]) -> T:
    """Open a read-only store (no index DDL) and run a query in a threadpool."""
    from app.graph.neo4j_store import Neo4jGraphStore

    def _run() -> T:
        with Neo4jGraphStore.from_settings(get_settings(), ensure_indexes=False) as store:
            return fn(store)

    return await run_in_threadpool(_run)


@router.get("/search")
async def graph_search(
    projectId: str = Query(min_length=1),
    q: str = Query(min_length=1),
    limit: int = Query(default=20, ge=1, le=50),
) -> dict[str, Any]:
    results = await _read(lambda s: s.search(projectId, q, limit))
    return {"results": results}


@router.get("/functions/{signature_id}/callers")
async def graph_callers(
    signature_id: str, projectId: str = Query(min_length=1)
) -> dict[str, Any]:
    functions = await _read(lambda s: s.callers(projectId, signature_id))
    return {"functions": functions}


@router.get("/functions/{signature_id}/callees")
async def graph_callees(
    signature_id: str, projectId: str = Query(min_length=1)
) -> dict[str, Any]:
    functions = await _read(lambda s: s.callees(projectId, signature_id))
    return {"functions": functions}


@router.get("/functions/{signature_id}/impact")
async def graph_impact(
    signature_id: str,
    projectId: str = Query(min_length=1),
    depth: int = Query(default=3, ge=1, le=5),
) -> dict[str, Any]:
    functions = await _read(lambda s: s.impact(projectId, signature_id, depth))
    return {"functions": functions}


@router.get("/overview")
async def graph_overview(projectId: str = Query(min_length=1)) -> dict[str, Any]:
    return await _read(lambda s: s.overview(projectId))
