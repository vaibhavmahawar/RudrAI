import asyncio
import os

os.environ.setdefault("DATABASE_URL", "postgresql://x:y@localhost:5432/z")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379")
os.environ.setdefault("INTERNAL_TOKEN", "test-internal-token")

from typing import Any  # noqa: E402

from app.models.base import CompleteOptions, Completion, Message, Usage  # noqa: E402
from app.tools.mcp_client import McpError, ToolRunResult  # noqa: E402
from app.tools.tool_loop import parse_directive, run_tool_loop  # noqa: E402

WRITE = '{"tool": "fs.write", "input": {"path": "a.py", "content": "x"}}'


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
    def __init__(self, *, raise_error: bool = False) -> None:
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self._raise = raise_error

    async def run_tool(
        self, run_step_id: str, tool_name: str, input: dict[str, Any], permissions: list[str]
    ) -> ToolRunResult:
        if self._raise:
            raise McpError("mcp-runtime unreachable")
        self.calls.append((tool_name, input))
        return ToolRunResult(status="SUCCEEDED", output={"bytes": 1}, latency_ms=2)


def _run(**kw: Any):  # type: ignore[no-untyped-def]
    return asyncio.run(run_tool_loop(**kw))


def test_parse_directive_fenced_and_bare() -> None:
    assert parse_directive('```json\n{"tool":"fs.read","input":{"path":"a"}}\n```') == {
        "tool": "fs.read",
        "input": {"path": "a"},
    }
    assert parse_directive('prefix {"tool":"fs.list","input":{}} suffix')["tool"] == "fs.list"
    assert parse_directive("just prose, no json") is None
    assert parse_directive('{"summary":"done"}') is None  # no "tool" key -> final


def test_parse_directive_remaps_synonym_keys() -> None:
    # Model wrote the file body under "data" and the target under "file"; both remap to the schema.
    directive = parse_directive(
        '{"tool":"fs.write","input":{"data":"print(1)","file":"a.py"}}'
    )
    assert directive == {"tool": "fs.write", "input": {"content": "print(1)", "path": "a.py"}}
    # A correct key already present is never clobbered by a synonym.
    keep = parse_directive('{"tool":"fs.write","input":{"content":"real","data":"junk"}}')
    assert keep == {"tool": "fs.write", "input": {"content": "real"}}


def test_loop_executes_tool_then_finalizes() -> None:
    mcp = FakeMcp()
    result = _run(
        provider=ScriptedProvider([WRITE, "Wrote the file. Done."]),
        model="m",
        opts=CompleteOptions(),
        system_task="task",
        allowed_tools={"fs.read", "fs.write"},
        permissions=["fs:read", "fs:write"],
        mcp=mcp,
        run_step_id="rs1",
    )
    assert len(mcp.calls) == 1 and mcp.calls[0][0] == "fs.write"
    assert result.invocations[0].status == "SUCCEEDED"
    assert result.content == "Wrote the file. Done."
    assert result.iterations == 2


def test_loop_denies_out_of_allowlist_tool() -> None:
    mcp = FakeMcp()
    result = _run(
        provider=ScriptedProvider(['{"tool":"fs.destroy","input":{}}', "giving up"]),
        model="m",
        opts=CompleteOptions(),
        system_task="task",
        allowed_tools={"fs.read"},
        permissions=["fs:read"],
        mcp=mcp,
        run_step_id="rs1",
    )
    assert mcp.calls == []  # never reached the runtime
    assert result.invocations[0].status == "DENIED"
    assert result.content == "giving up"


def test_loop_stops_gracefully_on_mcp_error() -> None:
    result = _run(
        provider=ScriptedProvider([WRITE, "unreachable"]),
        model="m",
        opts=CompleteOptions(),
        system_task="task",
        allowed_tools={"fs.write"},
        permissions=["fs:write"],
        mcp=FakeMcp(raise_error=True),
        run_step_id="rs1",
    )
    assert result.invocations[0].status == "FAILED"
    assert result.content == WRITE  # last completion, loop stopped


def test_require_writes_nudges_a_no_write_finish_into_writing() -> None:
    # Model tries to "finish" by pasting code in prose (no directive); require_writes pushes back
    # and it then persists via fs.write.
    mcp = FakeMcp()
    prose = "Here is the file:\n```jsx\n<App/>\n```"
    result = _run(
        provider=ScriptedProvider([prose, WRITE, "Saved. Done."]),
        model="m",
        opts=CompleteOptions(),
        system_task="task",
        allowed_tools={"fs.read", "fs.write"},
        permissions=["fs:read", "fs:write"],
        mcp=mcp,
        run_step_id="rs1",
        require_writes=True,
    )
    assert [c[0] for c in mcp.calls] == ["fs.write"]
    assert result.content == "Saved. Done."


def test_require_writes_gives_up_after_bounded_nudges() -> None:
    # Model never writes; the loop nudges at most twice, then accepts the final answer (the role
    # layer will still mark it FAILED for producing no files).
    mcp = FakeMcp()
    result = _run(
        provider=ScriptedProvider(["nope"] * 6),
        model="m",
        opts=CompleteOptions(),
        system_task="task",
        allowed_tools={"fs.write"},
        permissions=["fs:write"],
        mcp=mcp,
        run_step_id="rs1",
        require_writes=True,
    )
    assert mcp.calls == []
    assert result.content == "nope"
    assert result.iterations == 3  # initial finish + 2 nudged retries


def test_loop_without_runtime_answers_in_one_turn() -> None:
    mcp = FakeMcp()
    result = _run(
        provider=ScriptedProvider([WRITE]),
        model="m",
        opts=CompleteOptions(),
        system_task="task",
        allowed_tools={"fs.write"},
        permissions=["fs:write"],
        mcp=mcp,
        run_step_id=None,
    )
    assert result.iterations == 1
    assert result.invocations == []
    assert mcp.calls == []
