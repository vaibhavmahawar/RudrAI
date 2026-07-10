"""Evaluation judge seam (Level 11, M25). Token-guarded; stateless. The gateway builds the rubric +
transcript from durable run data and calls this to score; persistence + scoring math stay in the
gateway (Level 5 §0)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.core.config import get_settings
from app.core.security import require_internal_token
from app.evaluation.judge import Criterion, evaluate
from app.models.base import CompleteOptions, ProviderNotConfigured
from app.models.registry import build_registry

router = APIRouter(
    prefix="/internal/evaluations",
    tags=["evaluations"],
    dependencies=[Depends(require_internal_token)],
)


class CriterionIn(BaseModel):
    key: str = Field(min_length=1)
    description: str = ""


class JudgeRequest(BaseModel):
    model: str = Field(min_length=1)
    requirement: str = ""
    transcript: str = ""
    criteria: list[CriterionIn] = Field(default_factory=list)
    max_tokens: int = Field(default=1024, ge=1, le=8192)
    temperature: float = Field(default=0.0, ge=0.0, le=2.0)


class CriterionScoreOut(BaseModel):
    key: str
    score: float | None
    rationale: str


class UsageOut(BaseModel):
    prompt_tokens: int
    completion_tokens: int


class JudgeResponse(BaseModel):
    scores: list[CriterionScoreOut]
    summary: str
    prompt_key: str
    prompt_version: int
    provider: str
    model: str
    usage: UsageOut


@router.post("/judge", response_model=JudgeResponse)
async def judge(req: JudgeRequest) -> JudgeResponse:
    settings = get_settings()
    registry = build_registry(settings)
    try:
        provider = registry.resolve(req.model)
    except ProviderNotConfigured as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    result = await evaluate(
        provider,
        req.model,
        [Criterion(key=c.key, description=c.description) for c in req.criteria],
        req.requirement,
        req.transcript,
        CompleteOptions(max_tokens=req.max_tokens, temperature=req.temperature),
    )
    return JudgeResponse(
        scores=[
            CriterionScoreOut(key=s.key, score=s.score, rationale=s.rationale)
            for s in result.scores
        ],
        summary=result.summary,
        prompt_key=result.prompt_key,
        prompt_version=result.prompt_version,
        provider=result.provider,
        model=result.model,
        usage=UsageOut(
            prompt_tokens=result.prompt_tokens, completion_tokens=result.completion_tokens
        ),
    )
