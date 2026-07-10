"""Internal embeddings route (Level 6 §6.1, Level 8 §5). Token-guarded; JSON in/out.

`POST /internal/embeddings` embeds texts through the resolved provider and returns vectors only —
ai-engine stays stateless; the gateway owns the `embeddings` table and does the upsert (M8).
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.core.config import get_settings
from app.core.security import require_internal_token
from app.models.base import ProviderError, ProviderNotConfigured
from app.models.registry import build_registry

router = APIRouter(
    prefix="/internal/embeddings",
    tags=["embeddings"],
    dependencies=[Depends(require_internal_token)],
)


class EmbedRequest(BaseModel):
    model: str = Field(min_length=1)
    texts: list[str] = Field(min_length=1)


class EmbedResponse(BaseModel):
    model: str
    provider: str
    dim: int
    vectors: list[list[float]]


@router.post("", response_model=EmbedResponse)
async def embed(req: EmbedRequest) -> EmbedResponse:
    registry = build_registry(get_settings())
    try:
        provider = registry.resolve(req.model)
    except ProviderNotConfigured as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    try:
        vectors = await provider.embed(req.texts)
    except ProviderError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    dim = len(vectors[0]) if vectors else 0
    return EmbedResponse(model=req.model, provider=provider.name, dim=dim, vectors=vectors)
