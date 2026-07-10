"""MCP tool-calling loop (Level 8 §6). The model is prompted to emit either a JSON tool directive
(`{"tool": name, "input": {...}}`) or a final answer; we parse it, execute permitted tools via the
`McpClient` against mcp-runtime, feed the observation back, and iterate — bounded by `max_iters`.

Text-directive protocol (not native function-calling) keeps every provider — including the offline
mock — usable through one loop; a native tool-calling transport can slot in behind it later. The
loop is pure over its `provider`/`mcp` collaborators, so it is fully testable offline."""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from dataclasses import dataclass, field

from app.models.base import CompleteOptions, Message, ModelProvider
from app.tools.mcp_client import McpClient, McpError

_FENCED = re.compile(r"```(?:json)?\s*(\{.*?\})\s*```", re.DOTALL)
_BARE = re.compile(r"\{.*\}", re.DOTALL)
# fs.read observations feed the model the current file so it can extend it; 800 chars truncated
# real files mid-line and starved coding roles of context. 4000 keeps a typical component/route
# whole while still capping pathological outputs.
_OBS_LIMIT = 4000

# Code-writing roles sometimes "finish" by pasting the file into their summary instead of calling
# fs.write, so nothing is persisted and the step no-ops. When that happens we push back (bounded)
# and demand real writes rather than accepting the empty result.
_MAX_WRITE_NUDGES = 2
_WRITE_NUDGE = (
    "You have not written any files yet, and pasting file contents in prose does NOT save "
    "them. For EACH file, emit exactly one tool directive and wait for the OBSERVATION:\n"
    '{"tool": "fs.write", "input": {"path": "<relative/path>", "content": "<contents>"}}\n'
    "Write the first file now. Do not summarize until every file has been saved via fs.write."
)

# When a model passes a bare-string `input` (e.g. {"tool":"fs.read","input":"a.py"}) instead of an
# object, map it to the tool's primary argument so a minor format slip doesn't fail the call.
_STR_INPUT_KEY = {
    "fs.read": "path",
    "fs.list": "path",
    "fs.search": "query",
    "proc.run": "command",
}

# Models routinely name arguments by a plausible synonym (fs.write with "data"/"text" instead of
# "content", "file" instead of "path", …). Remap those to the schema's real keys so a wording slip
# doesn't fail the call. Keys compare lowercased; a correct key already present always wins.
_KEY_ALIASES: dict[str, dict[str, str]] = {
    "fs.write": {
        "data": "content",
        "text": "content",
        "contents": "content",
        "body": "content",
        "value": "content",
        "filecontent": "content",
        "file_content": "content",
        "file": "path",
        "filepath": "path",
        "file_path": "path",
        "filename": "path",
        "name": "path",
    },
    "fs.read": {"file": "path", "filepath": "path", "file_path": "path", "filename": "path"},
    "fs.list": {"dir": "path", "directory": "path", "file": "path"},
    "fs.search": {"q": "query", "text": "query", "term": "query", "pattern": "query"},
    "proc.run": {"cmd": "command", "program": "command", "executable": "command"},
}


def _apply_key_aliases(tool: str, inp: dict[str, object]) -> dict[str, object]:
    aliases = _KEY_ALIASES.get(tool)
    if not aliases:
        return inp
    out = dict(inp)
    for key in list(out.keys()):
        target = aliases.get(key) or aliases.get(key.lower())
        if not target or target == key:
            continue
        # Rename a synonym to its canonical key, but a correct key the model also sent always wins
        # (the redundant synonym is then dropped rather than left as a stray field).
        if target not in out:
            out[target] = out[key]
        del out[key]
    return out


@dataclass(frozen=True)
class ToolInvocation:
    tool: str
    input: dict[str, object]
    status: str  # SUCCEEDED | FAILED | TIMEOUT | DENIED
    latency_ms: int = 0
    error: str | None = None
    output: object | None = None  # tool result payload (e.g. proc.run's exitCode/stdout)


@dataclass
class LoopResult:
    content: str
    invocations: list[ToolInvocation] = field(default_factory=list)
    iterations: int = 0
    prompt_tokens: int = 0
    completion_tokens: int = 0
    provider: str = ""
    model: str = ""
    # True when a tool runtime was actually wired (mcp + run_step_id). Lets writing roles tell
    # "made no writes despite being able to" (a failure) from "ran offline and couldn't" (fine).
    tools_available: bool = False


def parse_directive(text: str) -> dict[str, object] | None:
    """Extract a `{"tool", "input"}` directive from model text, or None for a final answer."""
    match = _FENCED.search(text)
    raw = match.group(1) if match else None
    if raw is None:
        bare = _BARE.search(text)
        raw = bare.group(0) if bare else None
    if not raw:
        return None
    try:
        data: object = json.loads(raw)
    except (json.JSONDecodeError, ValueError):
        return None
    if not isinstance(data, dict) or not isinstance(data.get("tool"), str):
        return None
    tool = data["tool"]
    tool_input = data.get("input")
    if isinstance(tool_input, dict):
        normalized: dict[str, object] = _apply_key_aliases(tool, tool_input)
    elif isinstance(tool_input, str) and tool in _STR_INPUT_KEY:
        normalized = {_STR_INPUT_KEY[tool]: tool_input}
    else:
        normalized = {}
    return {"tool": tool, "input": normalized}


def _observation(tool: str, status: str, payload: object) -> str:
    body = json.dumps(payload, default=str)
    if len(body) > _OBS_LIMIT:
        body = body[:_OBS_LIMIT] + "…(truncated)"
    return f"OBSERVATION tool={tool} status={status}\n{body}"


async def run_tool_loop(
    *,
    provider: ModelProvider,
    model: str,
    opts: CompleteOptions,
    system_task: str,
    allowed_tools: set[str],
    permissions: list[str],
    mcp: McpClient | None = None,
    run_step_id: str | None = None,
    max_iters: int = 6,
    require_writes: bool = False,
    write_guard: Callable[[str], str | None] | None = None,
) -> LoopResult:
    messages: list[Message] = [Message(role="user", content=system_task)]
    result = LoopResult(content="", provider=provider.name, model=model)
    result.tools_available = mcp is not None and bool(run_step_id)
    wrote_file = False
    write_nudges = 0

    # No tool runtime (or no persisted step to scope it): answer in a single turn.
    if mcp is None or not run_step_id:
        completion = await provider.complete(model, messages, opts)
        result.content = completion.content
        result.iterations = 1
        result.prompt_tokens = completion.usage.prompt_tokens
        result.completion_tokens = completion.usage.completion_tokens
        result.provider = completion.provider
        result.model = completion.model
        return result

    for _ in range(max_iters):
        completion = await provider.complete(model, messages, opts)
        result.iterations += 1
        result.prompt_tokens += completion.usage.prompt_tokens
        result.completion_tokens += completion.usage.completion_tokens
        result.provider = completion.provider
        result.model = completion.model
        result.content = completion.content

        directive = parse_directive(completion.content)
        if directive is None:
            # A writing role that "finished" without persisting anything gets a bounded push-back to
            # actually call fs.write before we accept the (empty) result.
            if require_writes and not wrote_file and write_nudges < _MAX_WRITE_NUDGES:
                write_nudges += 1
                messages.append(Message(role="assistant", content=completion.content))
                messages.append(Message(role="user", content=_WRITE_NUDGE))
                continue
            return result  # final answer

        tool = str(directive["tool"])
        tool_input = directive["input"]
        assert isinstance(tool_input, dict)
        messages.append(Message(role="assistant", content=completion.content))

        if tool not in allowed_tools:
            result.invocations.append(
                ToolInvocation(tool=tool, input=tool_input, status="DENIED", error="not permitted")
            )
            messages.append(
                Message(role="user", content=_observation(tool, "DENIED", "tool not permitted"))
            )
            continue

        # Some roles (QA, DevOps) may only ADD files (tests, CI) — never edit built app source or
        # config. The guard rejects an out-of-bounds write with a DENIED observation so the model
        # retries with an allowed path instead of corrupting a working app (e.g. QA overwriting a
        # vite.config).
        if tool == "fs.write" and write_guard is not None:
            reason = write_guard(str(tool_input.get("path", "")))
            if reason is not None:
                result.invocations.append(
                    ToolInvocation(tool=tool, input=tool_input, status="DENIED", error=reason)
                )
                messages.append(Message(role="user", content=_observation(tool, "DENIED", reason)))
                continue

        try:
            run = await mcp.run_tool(run_step_id, tool, tool_input, permissions)
        except McpError as exc:
            result.invocations.append(
                ToolInvocation(tool=tool, input=tool_input, status="FAILED", error=str(exc))
            )
            return result  # tool runtime unreachable: stop with the answer so far

        result.invocations.append(
            ToolInvocation(
                tool=tool,
                input=tool_input,
                status=run.status,
                latency_ms=run.latency_ms,
                error=run.error,
                output=run.output,
            )
        )
        if tool == "fs.write" and run.status == "SUCCEEDED":
            wrote_file = True
        payload = run.output if run.status == "SUCCEEDED" else (run.error or run.status)
        messages.append(Message(role="user", content=_observation(tool, run.status, payload)))

    return result  # iterations exhausted
