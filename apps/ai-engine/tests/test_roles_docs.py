import asyncio
import os

os.environ.setdefault("DATABASE_URL", "postgresql://x:y@localhost:5432/z")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379")
os.environ.setdefault("INTERNAL_TOKEN", "test-internal-token")

from typing import Any  # noqa: E402

from app.models.base import CompleteOptions, Completion, Message, Usage  # noqa: E402
from app.roles.base import RoleContext  # noqa: E402
from app.roles.docs import DocsRole  # noqa: E402
from app.roles.registry import resolve_role  # noqa: E402
from app.tools.mcp_client import ToolRunResult  # noqa: E402

WRITE = '{"tool": "fs.write", "input": {"path": "README.md", "content": "# Docs"}}'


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


def test_docs_writes_documentation_files() -> None:
    mcp = FakeMcp()
    ctx = RoleContext(requirement="Document the API", run_step_id="rs1", mcp=mcp)  # type: ignore[arg-type]
    result = asyncio.run(
        DocsRole().run(ScriptedProvider([WRITE, "Wrote the README."]), "m", ctx, CompleteOptions())
    )
    assert result.output["files"] == ["README.md"]
    assert result.output["toolCalls"] == 1
    assert result.prompt_key == "docs.write"


def test_docs_resolves_and_flags() -> None:
    role = resolve_role("DOCS")
    assert isinstance(role, DocsRole)
    assert role.needs_tools is True and role.needs_graph is True
