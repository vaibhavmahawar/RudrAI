"""Shared base for tool-using, code-writing roles (Level 11 §4). Backend/Frontend (and later
QA/Security/Docs/DevOps) differ only by prompt, default title, and tool allowlist — the MCP
tool-calling loop (Level 8 §6), graph-context formatting, written-file collection, and result shape
are identical. A concrete role is therefore "a prompt + an allowlist"."""

from __future__ import annotations

import json

from app.context.format import format_graph_context
from app.models.base import CompleteOptions, ModelProvider
from app.prompts.library import get_prompt
from app.prompts.render import render
from app.prompts.stacks import apply_stack
from app.roles.base import Role, RoleContext, RoleResult
from app.tools.tool_loop import LoopResult, run_tool_loop

_FS_TOOLS = {"fs.read", "fs.list", "fs.search", "fs.write"}
_FS_PERMISSIONS = ["fs:read", "fs:write"]
# Files that are supporting material, not the actual build. A coding role that wrote ONLY these
# (e.g. the Frontend touched index.css but never rebuilt App.jsx, leaving the seed placeholder) has
# not done its job — it must also write a real source file. Judged case-insensitively by extension.
_SUPPORTING_EXTS = (
    ".css",
    ".scss",
    ".sass",
    ".less",
    ".json",
    ".md",
    ".txt",
    ".lock",
    ".gitignore",
    ".env",
)
# One tool call per turn, so the budget must cover exploration (list/read several files) AND writing
# a real multi-file app (component + styles + wiring). 8 was too tight — apps came out half-built.
_MAX_ITERS = 18


def design_context(ctx: RoleContext) -> str:
    """Pull the Architect's design (or the most recent prior output) from shared state (§2)."""
    for prior in reversed(ctx.prior_steps):
        if prior.role_type == "ARCHITECT":
            return json.dumps(prior.output)[:1500]
    if ctx.prior_steps:
        return json.dumps(ctx.prior_steps[-1].output)[:1500]
    return "(no prior design)"


def backend_context(ctx: RoleContext) -> str:
    """Surface the Backend step's API contract (its route summary + files it wrote) so the Frontend
    calls the EXACT paths/params the backend built instead of guessing. Without this the Frontend
    only sees the Architect's design and invents its own endpoint shape — the #1 cause of split-app
    'Failed to fetch' bugs (client GET /api/weather?city= vs server expecting ?lat=&lon=)."""
    for prior in reversed(ctx.prior_steps):
        if prior.role_type == "BACKEND":
            out = prior.output or {}
            summary = str(out.get("content") or "").strip()
            files = out.get("files") or []
            if summary or files:
                return json.dumps({"summary": summary[:1400], "files": files})[:1800]
    return "(no backend in this run — call keyless public APIs directly from the client)"


class CodingRole(Role):
    """Renders `prompt_key` with design + graph context, runs the tool loop over `allowed_tools`,
    and returns the written files + trace. Subclasses set the class attributes below."""

    prompt_key: str
    default_title: str = "Implement the change"
    allowed_tools: set[str] = _FS_TOOLS
    permissions: list[str] = _FS_PERMISSIONS
    needs_graph = True
    needs_tools = True
    # True for roles whose job is to produce code (backend/frontend): if they exercise the tools
    # but write no files, that's a genuine failure. Review/analysis roles (security/docs/devops/qa)
    # leave this False and are judged on whether the model produced an answer.
    requires_files: bool = False
    # True for roles that MUST write a real source file (not just a stylesheet/config) to count as
    # done — the Frontend, so "wrote only index.css and left the placeholder App" is a failure. The
    # Backend/Fixer legitimately fix by editing only package.json, so they leave this False.
    requires_substantive_file: bool = False

    def _augment_output(
        self, loop: LoopResult, output: dict[str, object]
    ) -> dict[str, object]:
        """Hook for role-specific derived fields (e.g. QA's test-run summary). Default: no-op."""
        return output

    def write_guard(self, path: str) -> str | None:
        """Optional additive-only guard: return an error string to REJECT a write to `path`, or None
        to allow it. Build roles allow everything; roles that run after the app is built (QA/DevOps)
        override this to restrict writes to their own files so they can't corrupt working code."""
        return None

    async def run(
        self,
        provider: ModelProvider,
        model: str,
        ctx: RoleContext,
        opts: CompleteOptions,
    ) -> RoleResult:
        version, template = get_prompt(self.prompt_key)
        graph_text, provenance = format_graph_context(ctx.graph_context)
        prompt = render(
            template,
            {
                "title": ctx.title or self.default_title,
                "requirement": ctx.requirement,
                "design": design_context(ctx),
                "graph": graph_text,
                # Only the Frontend prompt references this; extra vars are ignored by render().
                "api_contract": backend_context(ctx),
                # Only the Fixer prompt references this; extra vars are ignored by render().
                "error_log": ctx.error_log or "(none)",
            },
        )
        prompt = apply_stack(prompt, ctx.stack)
        loop = await run_tool_loop(
            provider=provider,
            model=model,
            opts=opts,
            system_task=prompt,
            allowed_tools=self.allowed_tools,
            permissions=self.permissions,
            mcp=ctx.mcp,
            run_step_id=ctx.run_step_id,
            max_iters=_MAX_ITERS,
            require_writes=self.requires_files,
            write_guard=self.write_guard,
        )
        files = sorted(
            {
                str(inv.input["path"])
                for inv in loop.invocations
                if inv.tool == "fs.write" and inv.status == "SUCCEEDED" and inv.input.get("path")
            }
        )
        tool_errors = [inv for inv in loop.invocations if inv.status != "SUCCEEDED"]
        has_content = bool(loop.content.strip())
        # Writing roles (backend/frontend/fixer) MUST persist files to count as done. Previously, a
        # role that made zero tool calls (e.g. pasted code in prose) fell through to the has_content
        # branch and falsely SUCCEEDED — shipping a "COMPLETED" run with an empty workspace. Now a
        # writing role is judged solely on whether files landed. Offline runs (no tool runtime, so
        # ctx.mcp/run_step_id is None) can't write, so exempt them; reviewers judge on content.
        if self.requires_files and loop.tools_available:
            if self.requires_substantive_file:
                # Require at least one SUBSTANTIVE source file, not just stylesheets/config. This
                # catches the Frontend "wrote only index.css and left the placeholder App" failure
                # that otherwise slips through as a false success.
                ok = any(not f.lower().endswith(_SUPPORTING_EXTS) for f in files)
            else:
                ok = bool(files)
        else:
            ok = has_content
        output: dict[str, object] = {
            "content": loop.content,
            "files": files,
            "toolCalls": len(loop.invocations),
            "toolErrors": len(tool_errors),
            "ok": ok,
            "contextUsed": provenance,
        }
        return RoleResult(
            output=self._augment_output(loop, output),
            reasoning_summary=(
                f"{self.role_type} wrote {len(files)} file(s) via "
                f"{len(loop.invocations)} tool call(s)."
            ),
            prompt_key=self.prompt_key,
            prompt_version=version,
            provider=loop.provider,
            model=loop.model,
            prompt_tokens=loop.prompt_tokens,
            completion_tokens=loop.completion_tokens,
        )
