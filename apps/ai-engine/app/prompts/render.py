"""Deterministic prompt rendering (Level 8 §3: "idempotent to render").

Grammar: `{{ name }}` where name is a Python-identifier-like token. Rendering is a pure function of
(content, variables): the same inputs always produce the same string. Missing values are a hard
error (never silently blank) so prompts can't drift or leak unfilled slots.

Kept in lock-step with the gateway's `extractVariables` (prompts.service.ts).
"""

from __future__ import annotations

import re

_PLACEHOLDER = re.compile(r"\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}")


def extract_variables(content: str) -> list[str]:
    """Ordered, de-duplicated placeholder names in `content`."""
    seen: list[str] = []
    for match in _PLACEHOLDER.finditer(content):
        name = match.group(1)
        if name not in seen:
            seen.append(name)
    return seen


class MissingVariables(Exception):
    def __init__(self, missing: list[str]) -> None:
        super().__init__(f"missing variables: {missing}")
        self.missing = missing


def render(content: str, variables: dict[str, str]) -> str:
    missing = [name for name in extract_variables(content) if name not in variables]
    if missing:
        raise MissingVariables(missing)
    return _PLACEHOLDER.sub(lambda m: str(variables[m.group(1)]), content)
