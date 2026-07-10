"""Agent step seam (Level 11 §1–2). Token-guarded; stateless. The gateway's run state machine calls
this once per step: PLANNER returns an ordered plan; other roles return their output. Durable state
(runs/run_steps) and event emission stay in the gateway (Level 5 §0)."""

from __future__ import annotations

import json
import re
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.context.builder import open_graph_context
from app.core.config import get_settings
from app.core.security import require_internal_token
from app.models.base import CompleteOptions, Message, ProviderNotConfigured
from app.models.registry import build_registry
from app.prompts.library import get_prompt
from app.prompts.render import render
from app.prompts.stacks import STACKS, list_stacks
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


_JSON_BLOCK = re.compile(r"\{.*\}", re.DOTALL)


class ClassifyStackRequest(BaseModel):
    requirement: str = Field(min_length=1)
    model: str = Field(min_length=1)
    # The caller's current/preferred stack (from the run's start form); used as the fallback when the
    # model can't produce a usable choice (e.g. offline mock).
    stack: str | None = None
    max_tokens: int = Field(default=400, ge=1, le=2048)


class ClassifyStackResponse(BaseModel):
    stack: str
    rationale: str


def _parse_classification(content: str) -> tuple[str | None, str]:
    match = _JSON_BLOCK.search(content)
    if not match:
        return None, ""
    try:
        data: Any = json.loads(match.group(0))
    except (json.JSONDecodeError, ValueError):
        return None, ""
    if not isinstance(data, dict):
        return None, ""
    stack = data.get("stack")
    rationale = data.get("rationale")
    return (
        stack if isinstance(stack, str) else None,
        str(rationale)[:400] if isinstance(rationale, str) else "",
    )


@router.post("/classify-stack", response_model=ClassifyStackResponse)
async def classify_stack(req: ClassifyStackRequest) -> ClassifyStackResponse:
    """Propose the single best target stack for a requirement so the run can pause for a one-tap user
    approval before building. Falls back to the caller's stack (or 'auto') when the model output isn't
    a usable choice, so the offline mock path stays deterministic."""
    settings = get_settings()
    registry = build_registry(settings)
    try:
        provider = registry.resolve(req.model)
    except ProviderNotConfigured as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    _, template = get_prompt("dispatcher.classify")
    catalogue = "\n".join(f"- {s['id']}: {s['label']} ({s['category']})" for s in list_stacks())
    prompt = render(template, {"requirement": req.requirement, "stacks": catalogue})
    completion = await provider.complete(
        req.model,
        [Message(role="user", content=prompt)],
        CompleteOptions(max_tokens=req.max_tokens, temperature=0.0),
    )
    stack_id, rationale = _parse_classification(completion.content)
    if not stack_id or stack_id not in STACKS:
        stack_id = req.stack if (req.stack and req.stack in STACKS) else "auto"
        rationale = rationale or "Defaulted from the requested stack."
    return ClassifyStackResponse(stack=stack_id, rationale=rationale)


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

    # Build structural graph context for roles that declare they need it (Level 8 §4); degrades to
    # None when Neo4j is unavailable so the step still runs.
    graph_context = None
    if role.needs_graph and req.project_id:
        ctx_result = await open_graph_context(settings, req.project_id, req.requirement)
        graph_context = ctx_result.to_dict() if ctx_result else None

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
        graph_context=graph_context,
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
