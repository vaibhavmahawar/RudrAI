"""QA role (Level 11 §4). Generates tests via the `fs` tools and runs them via `proc.run`, then
reports pass/fail. A `CodingRole` with an expanded allowlist (fs + proc) and an output hook that
summarizes the test runs from the loop's tool results."""

from __future__ import annotations

from app.roles.coding import CodingRole
from app.tools.tool_loop import LoopResult

# QA runs AFTER the app is built, so it may only ADD test files — never edit app source or config.


class QARole(CodingRole):
    role_type = "QA"
    prompt_key = "qa.test"
    default_title = "Write and run tests"
    allowed_tools = {"fs.read", "fs.list", "fs.search", "fs.write", "proc.run"}
    permissions = ["fs:read", "fs:write", "proc:exec"]

    def write_guard(self, path: str) -> str | None:
        low = path.lower().replace("\\", "/")
        base = low.rsplit("/", 1)[-1]
        is_test = (
            "__tests__" in low
            or "/tests/" in low
            or low.startswith("tests/")
            or "/test/" in low
            or low.startswith("test/")
            or ".test." in base
            or ".spec." in base
            or base.startswith(("test_", "test."))
            or base.endswith(("_test.py", "_spec.py"))
        )
        if is_test:
            return None
        return (
            "QA may only create TEST files (e.g. *.test.jsx, *.spec.ts, tests/, __tests__/). "
            "Do NOT edit application source, config, or build files — write your test to a test "
            "path instead."
        )

    def _augment_output(self, loop: LoopResult, output: dict[str, object]) -> dict[str, object]:
        runs: list[dict[str, object]] = []
        for inv in loop.invocations:
            if inv.tool != "proc.run":
                continue
            result = inv.output if isinstance(inv.output, dict) else {}
            exit_code = result.get("exitCode")
            runs.append(
                {
                    "command": inv.input.get("command"),
                    "exitCode": exit_code,
                    "passed": inv.status == "SUCCEEDED" and exit_code == 0,
                }
            )
        output["testRuns"] = runs
        output["passed"] = bool(runs) and all(r["passed"] for r in runs)
        return output
