"""Internal prompt rendering route (Milestone 6, Level 6 §6). Token-guarded; stateless.

The registry (source of truth) lives in Postgres behind api-gateway; ai-engine receives the
template content and renders it deterministically, so this service stays DB-free this milestone.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.core.security import require_internal_token
from app.prompts.render import MissingVariables, render

router = APIRouter(
    prefix="/internal/prompts",
    tags=["prompts"],
    dependencies=[Depends(require_internal_token)],
)


class RenderRequest(BaseModel):
    content: str = Field(min_length=1)
    variables: dict[str, str] = Field(default_factory=dict)


class RenderResponse(BaseModel):
    rendered: str


@router.post("/render", response_model=RenderResponse)
async def render_prompt(req: RenderRequest) -> RenderResponse:
    try:
        return RenderResponse(rendered=render(req.content, req.variables))
    except MissingVariables as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"missing": exc.missing},
        ) from exc
