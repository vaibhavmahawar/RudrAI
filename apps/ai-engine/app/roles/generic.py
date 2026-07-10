"""Generic downstream role (M14 placeholder, Level 11 §4 / D2).

Renders a role-parameterized prompt with the plan + prior outputs as shared-state context and
returns the model's text as the step output. Each role milestone (M15–M21) replaces this with a real
role (role-specific prompt, tools via MCP, memory/graph context, and an output contract)."""

from __future__ import annotations

import json

from app.models.base import CompleteOptions, ModelProvider
from app.prompts.library import get_prompt
from app.prompts.render import render
from app.prompts.stacks import apply_stack
from app.roles.base import Role, RoleContext, RoleResult

_PROMPT_KEY = "role.generic"


class GenericRole(Role):
    def __init__(self, role_type: str) -> None:
        self.role_type = role_type

    async def run(
        self,
        provider: ModelProvider,
        model: str,
        ctx: RoleContext,
        opts: CompleteOptions,
    ) -> RoleResult:
        version, template = get_prompt(_PROMPT_KEY)
        plan_text = "\n".join(f"- {s.role_type}: {s.title}" for s in ctx.plan) or "(none)"
        prior_text = (
            "\n".join(
                f"- {p.role_type}: {json.dumps(p.output)[:500]}" for p in ctx.prior_steps
            )
            or "(none)"
        )
        prompt = render(
            template,
            {
                "role": self.role_type,
                "title": ctx.title or f"{self.role_type} step",
                "requirement": ctx.requirement,
                "plan": plan_text,
                "prior": prior_text,
            },
        )
        prompt = apply_stack(prompt, ctx.stack)
        completion = await provider.complete(model, self._messages(prompt), opts)
        return RoleResult(
            output={"content": completion.content},
            reasoning_summary=f"{self.role_type} produced output ({completion.provider}).",
            prompt_key=_PROMPT_KEY,
            prompt_version=version,
            provider=completion.provider,
            model=completion.model,
            prompt_tokens=completion.usage.prompt_tokens,
            completion_tokens=completion.usage.completion_tokens,
        )
