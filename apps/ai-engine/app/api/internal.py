"""Internal model routes (Level 6 §6.1). Token-guarded; JSON in/out.

`POST /internal/models/complete` runs a completion through the resolved provider.
`GET /internal/models` reports configured providers + default (used by the gateway seam check).
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.core.config import get_settings
from app.core.security import require_internal_token
from app.models.base import CompleteOptions, Message, ProviderNotConfigured
from app.models.registry import build_registry

router = APIRouter(
    prefix="/internal/models",
    tags=["models"],
    dependencies=[Depends(require_internal_token)],
)


class MessageIn(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str = Field(min_length=1)


class CompleteRequest(BaseModel):
    model: str = Field(min_length=1)
    messages: list[MessageIn] = Field(min_length=1)
    max_tokens: int = Field(default=512, ge=1, le=8192)
    temperature: float = Field(default=0.0, ge=0.0, le=2.0)


class UsageOut(BaseModel):
    prompt_tokens: int
    completion_tokens: int


class CompleteResponse(BaseModel):
    model: str
    provider: str
    content: str
    finish_reason: str
    usage: UsageOut


class ModelsResponse(BaseModel):
    providers: list[str]
    default: str


@router.get("", response_model=ModelsResponse)
async def list_models() -> ModelsResponse:
    registry = build_registry(get_settings())
    return ModelsResponse(providers=registry.available(), default=registry.default)


@router.post("/complete", response_model=CompleteResponse)
async def complete(req: CompleteRequest) -> CompleteResponse:
    registry = build_registry(get_settings())
    try:
        provider = registry.resolve(req.model)
    except ProviderNotConfigured as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    result = await provider.complete(
        req.model,
        [Message(role=m.role, content=m.content) for m in req.messages],
        CompleteOptions(max_tokens=req.max_tokens, temperature=req.temperature),
    )
    return CompleteResponse(
        model=result.model,
        provider=result.provider,
        content=result.content,
        finish_reason=result.finish_reason,
        usage=UsageOut(
            prompt_tokens=result.usage.prompt_tokens,
            completion_tokens=result.usage.completion_tokens,
        ),
    )
