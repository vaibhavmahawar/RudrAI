import asyncio
import os

os.environ.setdefault("DATABASE_URL", "postgresql://x:y@localhost:5432/z")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379")
os.environ.setdefault("INTERNAL_TOKEN", "test-internal-token")

from typing import Any  # noqa: E402

from app.models.base import CompleteOptions, Completion, Message, Usage  # noqa: E402
from app.roles.base import RoleContext  # noqa: E402
from app.roles.registry import resolve_role  # noqa: E402
from app.roles.security import SecurityRole  # noqa: E402
from app.tools.mcp_client import ToolRunResult  # noqa: E402

READ = '{"tool": "fs.read", "input": {"path": "auth.py"}}'
FINDINGS = '{"findings": [{"severity": "high", "title": "Hardcoded secret", "file": "auth.py"}]}'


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
        return ToolRunResult(status="SUCCEEDED", output={"content": "SECRET=abc"}, latency_ms=1)


def test_security_inspects_then_reports_findings() -> None:
    mcp = FakeMcp()
    ctx = RoleContext(requirement="Review auth", run_step_id="rs1", mcp=mcp)  # type: ignore[arg-type]
    result = asyncio.run(
        SecurityRole().run(ScriptedProvider([READ, FINDINGS]), "m", ctx, CompleteOptions())
    )
    findings = result.output["findings"]
    assert len(findings) == 1 and findings[0]["severity"] == "high"
    assert result.output["toolCalls"] == 1
    assert "files" not in result.output  # read-only role drops files
    assert result.prompt_key == "security.review"


def test_security_no_findings_without_runtime() -> None:
    result = asyncio.run(
        SecurityRole().run(
            ScriptedProvider(["prose, no json"]),
            "m",
            RoleContext(requirement="x"),
            CompleteOptions(),
        )
    )
    assert result.output["findings"] == []
    assert result.output["toolCalls"] == 0


def test_security_is_read_only() -> None:
    role = resolve_role("SECURITY")
    assert isinstance(role, SecurityRole)
    assert role.permissions == ["fs:read"]
    assert "fs.write" not in role.allowed_tools
    assert "proc.run" not in role.allowed_tools
