import asyncio
import os

os.environ.setdefault("DATABASE_URL", "postgresql://x:y@localhost:5432/z")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379")
os.environ.setdefault("INTERNAL_TOKEN", "test-internal-token")

from typing import Any  # noqa: E402

from app.models.base import CompleteOptions, Completion, Message, Usage  # noqa: E402
from app.roles.base import RoleContext  # noqa: E402
from app.roles.qa import QARole  # noqa: E402
from app.roles.registry import resolve_role  # noqa: E402
from app.tools.mcp_client import ToolRunResult  # noqa: E402

WRITE = '{"tool": "fs.write", "input": {"path": "tests/test_health.py", "content": "x"}}'
RUN = '{"tool": "proc.run", "input": {"command": "pytest", "args": ["-q"]}}'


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
    def __init__(self, exit_code: int = 0) -> None:
        self._exit = exit_code

    async def run_tool(
        self, run_step_id: str, tool_name: str, input: dict[str, Any], permissions: list[str]
    ) -> ToolRunResult:
        if tool_name == "proc.run":
            return ToolRunResult(
                status="SUCCEEDED",
                output={"exitCode": self._exit, "stdout": "1 passed", "stderr": ""},
                latency_ms=5,
            )
        return ToolRunResult(status="SUCCEEDED", output={"bytes": 10}, latency_ms=1)


def _run(provider: ScriptedProvider, mcp: FakeMcp) -> Any:
    ctx = RoleContext(requirement="Add tests", run_step_id="rs1", mcp=mcp)  # type: ignore[arg-type]
    return asyncio.run(QARole().run(provider, "m", ctx, CompleteOptions()))


def test_qa_writes_tests_runs_them_and_passes() -> None:
    result = _run(ScriptedProvider([WRITE, RUN, "All tests passed."]), FakeMcp(exit_code=0))
    assert result.output["files"] == ["tests/test_health.py"]
    assert result.output["toolCalls"] == 2
    assert result.output["testRuns"] == [{"command": "pytest", "exitCode": 0, "passed": True}]
    assert result.output["passed"] is True
    assert result.prompt_key == "qa.test"


def test_qa_reports_failing_tests() -> None:
    result = _run(ScriptedProvider([RUN, "Tests failed."]), FakeMcp(exit_code=1))
    assert result.output["testRuns"][0]["exitCode"] == 1
    assert result.output["testRuns"][0]["passed"] is False
    assert result.output["passed"] is False


def test_qa_without_runtime_makes_no_tool_calls() -> None:
    result = asyncio.run(
        QARole().run(
            ScriptedProvider(["prose only"]), "m", RoleContext(requirement="x"), CompleteOptions()
        )
    )
    assert result.output["toolCalls"] == 0
    assert result.output["testRuns"] == []
    assert result.output["passed"] is False


def test_qa_resolves_with_proc_permission() -> None:
    role = resolve_role("QA")
    assert isinstance(role, QARole)
    assert "proc:exec" in role.permissions
    assert "proc.run" in role.allowed_tools
