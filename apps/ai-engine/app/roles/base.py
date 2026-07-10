"""Role base class + the shared-state context passed to every step (Level 11 §1–2).

A role is stateless compute: given the requirement, the plan, and prior step outputs (the shared run
state), it builds a prompt, calls the model, and returns a structured output. It never calls another
role and — in M14 — never calls tools. The durable state machine lives in the gateway."""

from __future__ import annotations

import abc
from dataclasses import dataclass, field
from typing import Any

from app.models.base import CompleteOptions, Message, ModelProvider
from app.tools.mcp_client import McpClient

# The eight Engineering Roles (Level 11 §4); mirrors the Prisma `RoleType` enum.
ROLE_TYPES: tuple[str, ...] = (
    "PLANNER",
    "ARCHITECT",
    "BACKEND",
    "FRONTEND",
    "QA",
    "SECURITY",
    "DOCS",
    "DEVOPS",
)

# Default role flow when the Planner has no explicit `roleFlow` and no usable model output
# (Level 11 §3). Lean, single-builder default: a design brief then the Builder (Frontend) that owns
# the whole app — the fewest steps that ship a runnable, previewable app. BACKEND is added by the
# Planner only when a server is truly needed; the optional review/ops roles (QA/SECURITY/DOCS and
# DEVOPS) are opt-in via an explicit roleFlow, not part of the default path.
DEFAULT_FLOW: tuple[str, ...] = (
    "ARCHITECT",
    "FRONTEND",
)


@dataclass(frozen=True)
class PlanStep:
    role_type: str
    title: str


@dataclass(frozen=True)
class PriorStep:
    role_type: str
    title: str
    output: dict[str, Any]


@dataclass(frozen=True)
class RoleContext:
    requirement: str
    role_flow: list[str] | None = None
    plan: list[PlanStep] = field(default_factory=list)
    prior_steps: list[PriorStep] = field(default_factory=list)
    title: str = ""
    # Chosen target-stack id (the run's "stack tag"); steers all roles to one stack. None/"auto"
    # applies the light auto nudge (see app.prompts.stacks).
    stack: str | None = None
    # Structural graph context (Level 8 §4), built by the agents/step handler for `needs_graph`
    # roles. `{overview, matches, keywords}` or None when unavailable.
    graph_context: dict[str, Any] | None = None
    # Tool access for `needs_tools` roles (Level 8 §6). `mcp`/`run_step_id` are set by the handler;
    # the loop only invokes tools when both are present (offline runs make zero tool calls).
    project_id: str | None = None
    run_step_id: str | None = None
    mcp: McpClient | None = None
    # Captured startup error + logs, supplied only for the self-healing Fixer role (task="repair").
    error_log: str | None = None


@dataclass(frozen=True)
class RoleResult:
    output: dict[str, Any]
    reasoning_summary: str
    prompt_key: str
    prompt_version: int
    provider: str = ""
    model: str = ""
    prompt_tokens: int = 0
    completion_tokens: int = 0


class Role(abc.ABC):
    """Every Engineering Role implements `run`. `role_type` matches the Prisma enum."""

    role_type: str
    # When True, the agents/step handler builds graph context (Level 8 §4) before running the role.
    needs_graph: bool = False
    # When True, the handler injects an McpClient + run_step_id so the role can call tools (§6).
    needs_tools: bool = False

    @abc.abstractmethod
    async def run(
        self,
        provider: ModelProvider,
        model: str,
        ctx: RoleContext,
        opts: CompleteOptions,
    ) -> RoleResult: ...

    @staticmethod
    def _messages(system_and_task: str) -> list[Message]:
        # Templates carry SYSTEM/TASK/CONTEXT inline; sent as a single user turn keeps the mock
        # provider deterministic and the rendering idempotent (Level 8 §3).
        return [Message(role="user", content=system_and_task)]
