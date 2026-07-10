"""Planner role (Level 11 §4). Decomposes a requirement into an ordered plan of role steps.

Order of precedence: an explicit caller `roleFlow` → a valid JSON plan parsed from the model →
the default flow. The last branch keeps the mock/offline path deterministic (the mock echoes its
input, which is not a plan, so the default flow is used)."""

from __future__ import annotations

import json
import re
from typing import Any

from app.models.base import CompleteOptions, ModelProvider
from app.prompts.library import get_prompt
from app.prompts.render import render
from app.prompts.stacks import apply_stack
from app.roles.base import DEFAULT_FLOW, ROLE_TYPES, Role, RoleContext, RoleResult

_JSON_BLOCK = re.compile(r"\{.*\}", re.DOTALL)
_PROMPT_KEY = "planner.plan"


def _title_for(role_type: str) -> str:
    return f"{role_type.title()} step"


def _plan_from_flow(flow: list[str]) -> list[dict[str, str]]:
    steps: list[dict[str, str]] = []
    for role_type in flow:
        rt = role_type.upper()
        if rt in ROLE_TYPES and rt != "PLANNER":
            steps.append({"roleType": rt, "title": _title_for(rt)})
    return steps


def _parse_model_plan(content: str) -> list[dict[str, str]] | None:
    match = _JSON_BLOCK.search(content)
    if not match:
        return None
    try:
        data: Any = json.loads(match.group(0))
    except (json.JSONDecodeError, ValueError):
        return None
    raw = data.get("plan") if isinstance(data, dict) else None
    if not isinstance(raw, list):
        return None
    steps: list[dict[str, str]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        rt = str(item.get("roleType", "")).upper()
        if rt in ROLE_TYPES and rt != "PLANNER":
            title = str(item.get("title") or _title_for(rt)).strip()[:200]
            steps.append({"roleType": rt, "title": title})
    return steps or None


class PlannerRole(Role):
    role_type = "PLANNER"

    async def run(
        self,
        provider: ModelProvider,
        model: str,
        ctx: RoleContext,
        opts: CompleteOptions,
    ) -> RoleResult:
        version, template = get_prompt(_PROMPT_KEY)
        allowed = ", ".join(r for r in ROLE_TYPES if r != "PLANNER")
        prompt = render(template, {"requirement": ctx.requirement, "roles": allowed})
        prompt = apply_stack(prompt, ctx.stack)
        completion = await provider.complete(model, self._messages(prompt), opts)

        source = "roleFlow"
        if ctx.role_flow:
            steps = _plan_from_flow(ctx.role_flow)
        else:
            parsed = _parse_model_plan(completion.content)
            if parsed:
                steps, source = parsed, "model"
            else:
                steps, source = _plan_from_flow(list(DEFAULT_FLOW)), "default"
        if not steps:  # roleFlow with no valid roles → default flow
            steps, source = _plan_from_flow(list(DEFAULT_FLOW)), "default"

        return RoleResult(
            output={"plan": steps},
            reasoning_summary=f"Planned {len(steps)} step(s) via {source}.",
            prompt_key=_PROMPT_KEY,
            prompt_version=version,
            provider=completion.provider,
            model=completion.model,
            prompt_tokens=completion.usage.prompt_tokens,
            completion_tokens=completion.usage.completion_tokens,
        )
