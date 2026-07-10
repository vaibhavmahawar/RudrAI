import asyncio
import os

os.environ.setdefault("DATABASE_URL", "postgresql://x:y@localhost:5432/z")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379")
os.environ.setdefault("INTERNAL_TOKEN", "test-internal-token")

from typing import Any  # noqa: E402

from app.models.base import CompleteOptions, Completion, Message, Usage  # noqa: E402
from app.roles.base import ROLE_TYPES, RoleContext  # noqa: E402
from app.roles.devops import DevOpsRole  # noqa: E402
from app.roles.generic import GenericRole  # noqa: E402
from app.roles.registry import resolve_role  # noqa: E402
from app.tools.mcp_client import ToolRunResult  # noqa: E402

WRITE = '{"tool": "fs.write", "input": {"path": ".github/workflows/ci.yml", "content": "on: push"}}'
OPEN_PR = '{"tool": "github.openPR", "input": {"title": "CI", "head": "ci-branch"}}'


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
        if tool_name == "github.openPR":
            return ToolRunResult(
                status="SUCCEEDED",
                output={"number": 7, "url": "https://github.com/o/r/pull/7"},
                latency_ms=3,
            )
        return ToolRunResult(status="SUCCEEDED", output={"bytes": 8}, latency_ms=1)


def test_devops_writes_config_files() -> None:
    mcp = FakeMcp()
    ctx = RoleContext(requirement="Add CI", run_step_id="rs1", mcp=mcp)  # type: ignore[arg-type]
    result = asyncio.run(
        DevOpsRole().run(ScriptedProvider([WRITE, "Added CI."]), "m", ctx, CompleteOptions())
    )
    assert result.output["files"] == [".github/workflows/ci.yml"]
    assert result.output["toolCalls"] == 1
    assert result.output["pullRequest"] is None
    assert result.prompt_key == "devops.deploy"


def test_devops_opens_pr_and_surfaces_it() -> None:
    mcp = FakeMcp()
    ctx = RoleContext(requirement="Add CI", run_step_id="rs1", mcp=mcp)  # type: ignore[arg-type]
    result = asyncio.run(
        DevOpsRole().run(ScriptedProvider([OPEN_PR, "Opened a PR."]), "m", ctx, CompleteOptions())
    )
    assert result.output["pullRequest"] == {"number": 7, "url": "https://github.com/o/r/pull/7"}


def test_devops_has_github_pr_permission() -> None:
    role = DevOpsRole()
    assert "github:pr" in role.permissions
    assert "github.openPR" in role.allowed_tools


def test_all_role_types_resolve_to_real_roles() -> None:
    # As of M21 every role type has a real implementation; none fall back to GenericRole.
    for role_type in ROLE_TYPES:
        assert not isinstance(resolve_role(role_type), GenericRole)
