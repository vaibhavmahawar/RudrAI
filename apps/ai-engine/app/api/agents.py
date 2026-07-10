"""Agent step seam (Level 11 §1–2). Token-guarded; stateless. The gateway's run state machine calls
this once per step: PLANNER returns an ordered plan; other roles return their output. Durable state
(runs/run_steps) and event emission stay in the gateway (Level 5 §0)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.core.config import get_settings
from app.core.security import require_internal_token
from app.models.base import CompleteOptions, ProviderNotConfigured
from app.models.registry import build_registry
from app.roles.base import PlanStep, PriorStep, RoleContext
from app.roles.fixer import FixerRole
from app.roles.registry import resolve_role
from app.tools.mcp_client import McpClient

router = APIRouter(
    prefix="/internal/agents",
    tags=["agents"],
    dependencies=[Depends(require_internal_token)],
)


class PlanStepIn(BaseModel):
    role_type: str = Field(min_length=1)
    title: str = ""


class PriorStepIn(BaseModel):
    role_type: str = Field(min_length=1)
    title: str = ""
    output: dict[str, Any] = Field(default_factory=dict)


class StepRequest(BaseModel):
    role_type: str = Field(min_length=1)
    model: str = Field(min_length=1)
    requirement: str = Field(min_length=1)
    title: str = ""
    stack: str | None = None
    project_id: str | None = None
    run_step_id: str | None = None
    role_flow: list[str] | None = None
    plan: list[PlanStepIn] = Field(default_factory=list)
    prior_steps: list[PriorStepIn] = Field(default_factory=list)
    max_tokens: int = Field(default=1024, ge=1, le=8192)
    temperature: float = Field(default=0.0, ge=0.0, le=2.0)
    # Self-healing loop: when task == "repair", run the Fixer role (ignoring role_type) with the
    # captured startup failure in error_log, so it can edit the workspace and make the app boot.
    task: str | None = None
    error_log: str | None = None


class UsageOut(BaseModel):
    prompt_tokens: int
    completion_tokens: int


class StepResponse(BaseModel):
    role_type: str
    output: dict[str, Any]
    reasoning_summary: str
    prompt_key: str
    prompt_version: int
    provider: str
    model: str
    usage: UsageOut


@router.post("/step", response_model=StepResponse)
async def run_step(req: StepRequest) -> StepResponse:
    settings = get_settings()
    registry = build_registry(settings)
    try:
        provider = registry.resolve(req.model)
    except ProviderNotConfigured as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    try:
        role = FixerRole() if req.task == "repair" else resolve_role(req.role_type)
    except KeyError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    # Tool access for tool-using roles (Level 8 §6); the loop only fires when it also has a
    # run_step_id (mcp-runtime resolves the project sandbox from it).
    mcp = McpClient(settings.mcp_runtime_url, settings.internal_token) if role.needs_tools else None

    ctx = RoleContext(
        requirement=req.requirement,
        role_flow=req.role_flow,
        plan=[PlanStep(role_type=p.role_type.upper(), title=p.title) for p in req.plan],
        prior_steps=[
            PriorStep(role_type=p.role_type.upper(), title=p.title, output=p.output)
            for p in req.prior_steps
        ],
        title=req.title,
        stack=req.stack,
        graph_context=None,
        project_id=req.project_id,
        run_step_id=req.run_step_id,
        mcp=mcp,
        error_log=req.error_log,
    )
    result = await role.run(
        provider,
        req.model,
        ctx,
        CompleteOptions(max_tokens=req.max_tokens, temperature=req.temperature),
    )
    return StepResponse(
        role_type=req.role_type.upper(),
        output=result.output,
        reasoning_summary=result.reasoning_summary,
        prompt_key=result.prompt_key,
        prompt_version=result.prompt_version,
        provider=result.provider,
        model=result.model,
        usage=UsageOut(
            prompt_tokens=result.prompt_tokens, completion_tokens=result.completion_tokens
        ),
    )
