"""Architect role (Level 11 §4). System/HLD design + ADRs, grounded in structural graph context
(Level 8 §4). Output is best-effort parsed against the design contract with a text fallback, plus
provenance of the graph context it used."""

from __future__ import annotations

import json
import re
from typing import Any

from app.context.format import format_graph_context
from app.models.base import CompleteOptions, ModelProvider
from app.prompts.library import get_prompt
from app.prompts.render import render
from app.prompts.stacks import apply_stack
from app.roles.base import Role, RoleContext, RoleResult

_PROMPT_KEY = "architect.design"
_JSON_BLOCK = re.compile(r"\{.*\}", re.DOTALL)


def _parse_design(content: str) -> dict[str, Any] | None:
    match = _JSON_BLOCK.search(content)
    if not match:
        return None
    try:
        data: Any = json.loads(match.group(0))
    except (json.JSONDecodeError, ValueError):
        return None
    design = data.get("design") if isinstance(data, dict) else None
    return design if isinstance(design, dict) else None


class ArchitectRole(Role):
    role_type = "ARCHITECT"
    needs_graph = True

    async def run(
        self,
        provider: ModelProvider,
        model: str,
        ctx: RoleContext,
        opts: CompleteOptions,
    ) -> RoleResult:
        version, template = get_prompt(_PROMPT_KEY)
        graph_text, provenance = format_graph_context(ctx.graph_context)
        plan_text = "\n".join(f"- {s.role_type}: {s.title}" for s in ctx.plan) or "(none)"
        prior_text = (
            "\n".join(f"- {p.role_type}: {json.dumps(p.output)[:500]}" for p in ctx.prior_steps)
            or "(none)"
        )
        prompt = render(
            template,
            {
                "title": ctx.title or "Design the system",
                "requirement": ctx.requirement,
                "plan": plan_text,
                "prior": prior_text,
                "graph": graph_text,
            },
        )
        prompt = apply_stack(prompt, ctx.stack)
        completion = await provider.complete(model, self._messages(prompt), opts)
        design = _parse_design(completion.content)
        return RoleResult(
            output={"content": completion.content, "design": design, "contextUsed": provenance},
            reasoning_summary=f"Architect design ({'structured' if design else 'prose'}).",
            prompt_key=_PROMPT_KEY,
            prompt_version=version,
            provider=completion.provider,
            model=completion.model,
            prompt_tokens=completion.usage.prompt_tokens,
            completion_tokens=completion.usage.completion_tokens,
        )
