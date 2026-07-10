import asyncio
import os

os.environ.setdefault("DATABASE_URL", "postgresql://x:y@localhost:5432/z")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379")
os.environ.setdefault("INTERNAL_TOKEN", "test-internal-token")

from typing import Any  # noqa: E402

from app.models.base import CompleteOptions, Completion, Message, Usage  # noqa: E402
from app.roles.base import PriorStep, RoleContext  # noqa: E402
from app.roles.frontend import FrontendRole  # noqa: E402
from app.roles.registry import resolve_role  # noqa: E402
from app.tools.mcp_client import ToolRunResult  # noqa: E402

WRITE = '{"tool": "fs.write", "input": {"path": "src/Settings.tsx", "content": "<div/>"}}'


class ScriptedProvider:
    name = "scripted"

    def __init__(self, scripts: list[str]) -> None:
        self._scripts = scripts
        self._i = 0

    async def complete(
        self, model: str, messages: list[Message], opts: CompleteOptions
    ) -> Completion:
        content = self._scripts[self._i] if self._i < len(self._scripts) else "done"
        self._i += 1
        return Completion(model=model, content=content, provider=self.name, usage=Usage(1, 1))

    async def embed(self, texts: list[str]) -> list[list[float]]:
        return [[0.0] for _ in texts]


class FakeMcp:
    async def run_tool(
        self, run_step_id: str, tool_name: str, input: dict[str, Any], permissions: list[str]
    ) -> ToolRunResult:
        return ToolRunResult(status="SUCCEEDED", output={"bytes": 6}, latency_ms=1)


def test_frontend_writes_component_files() -> None:
    ctx = RoleContext(
        requirement="Build a settings page",
        prior_steps=[PriorStep(role_type="ARCHITECT", title="Design", output={"summary": "d"})],
        run_step_id="rs1",
        mcp=FakeMcp(),  # type: ignore[arg-type]
    )
    result = asyncio.run(
        FrontendRole().run(
            ScriptedProvider([WRITE, "Built the settings page. Done."]), "m", ctx, CompleteOptions()
        )
    )
    assert result.output["files"] == ["src/Settings.tsx"]
    assert result.output["toolCalls"] == 1
    assert result.prompt_key == "frontend.build"


def test_frontend_resolves_and_flags() -> None:
    role = resolve_role("FRONTEND")
    assert isinstance(role, FrontendRole)
    assert role.needs_tools is True and role.needs_graph is True
