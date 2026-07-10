"""Security role (Level 11 §4). Read-only reviewer: inspects the workspace and graph context for
vulnerabilities, secrets, and authz gaps via `fs.read`/`fs.search`/`fs.list` (never writes or runs
commands) and emits structured findings. A `CodingRole` with a read-only allowlist + a findings
hook."""

from __future__ import annotations

import json
import re
from typing import Any

from app.roles.coding import CodingRole
from app.tools.tool_loop import LoopResult

_JSON_BLOCK = re.compile(r"\{.*\}", re.DOTALL)
_MAX_FINDINGS = 50


def _parse_findings(content: str) -> list[dict[str, Any]]:
    match = _JSON_BLOCK.search(content)
    if not match:
        return []
    try:
        data: Any = json.loads(match.group(0))
    except (json.JSONDecodeError, ValueError):
        return []
    raw = data.get("findings") if isinstance(data, dict) else None
    if not isinstance(raw, list):
        return []
    return [f for f in raw if isinstance(f, dict)][:_MAX_FINDINGS]


class SecurityRole(CodingRole):
    role_type = "SECURITY"
    prompt_key = "security.review"
    default_title = "Review for security issues"
    allowed_tools = {"fs.read", "fs.list", "fs.search"}
    permissions = ["fs:read"]

    def _augment_output(self, loop: LoopResult, output: dict[str, object]) -> dict[str, object]:
        output.pop("files", None)  # read-only role never writes
        output["findings"] = _parse_findings(loop.content)
        return output
