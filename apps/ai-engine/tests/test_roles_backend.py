import asyncio
import os

os.environ.setdefault("DATABASE_URL", "postgresql://x:y@localhost:5432/z")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379")
os.environ.setdefault("INTERNAL_TOKEN", "test-internal-token")

from typing import Any  # noqa: E402

from app.models.base import CompleteOptions, Completion, Message, Usage  # noqa: E402
from app.roles.backend import BackendRole  # noqa: E402
from app.roles.base import PriorStep, RoleContext  # noqa: E402
from app.tools.mcp_client import ToolRunResult  # noqa: E402

WRITE = '{"tool": "fs.write", "input": {"path": "src/health.py", "content": "ok"}}'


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
        return Completion(model=model, content=content, provider=self.name, usage=Usage(2, 2))

    async def embed(self, texts: list[str]) -> list[list[float]]:
        return [[0.0] for _ in texts]


class FakeMcp:
    async def run_tool(
        self, run_step_id: str, tool_name: str, input: dict[str, Any], permissions: list[str]
    ) -> ToolRunResult:
        return ToolRunResult(status="SUCCEEDED", output={"bytes": 2}, latency_ms=1)


def test_backend_writes_files_and_reports_trace() -> None:
    ctx = RoleContext(
        requirement="Add a /health route",
        title="Implement",
        prior_steps=[PriorStep(role_type="ARCHITECT", title="Design", output={"summary": "d"})],
        run_step_id="rs1",
        mcp=FakeMcp(),  # type: ignore[arg-type]
    )
    result = asyncio.run(
        BackendRole().run(
            ScriptedProvider([WRITE, "Added the health route. Done."]),
            "m",
            ctx,
            CompleteOptions(),
        )
    )
    assert result.output["files"] == ["src/health.py"]
    assert result.output["toolCalls"] == 1
    assert result.output["content"] == "Added the health route. Done."
    assert result.prompt_key == "backend.implement"


def test_backend_without_runtime_makes_no_tool_calls() -> None:
    result = asyncio.run(
        BackendRole().run(
            ScriptedProvider(["just prose, no tools"]),
            "m",
            RoleContext(requirement="x"),
            CompleteOptions(),
        )
    )
    assert result.output["files"] == []
    assert result.output["toolCalls"] == 0


def test_backend_flags() -> None:
    role = BackendRole()
    assert role.needs_tools is True
    assert role.needs_graph is True
