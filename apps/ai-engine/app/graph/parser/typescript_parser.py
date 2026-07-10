"""Heuristic TS/JS parser (regex + brace matching). Extracts top-level `function` declarations,
arrow/function `const` assignments, and class methods, with an approximate line span and the callee
names in each body. This is a deliberate v1 stand-in for tree-sitter (Level 10 KG1) — good enough to
seed the call graph, swappable behind `LanguageParser` without touching sync/store."""

from __future__ import annotations

import re

from app.graph.models import ParsedFile, ParsedFunction

_IDENT = r"[A-Za-z_$][\w$]*"
_KEYWORDS = frozenset(
    {
        "if", "for", "while", "switch", "catch", "return", "function", "await", "typeof",
        "new", "super", "else", "do", "with", "yield", "throw", "in", "of", "case",
    }
)

_FUNC_DECL = re.compile(rf"\bfunction\s+({_IDENT})\s*\(")
_ARROW_CONST = re.compile(
    rf"\b(?:export\s+)?(?:const|let|var)\s+({_IDENT})\s*=\s*(?:async\s+)?"
    rf"(?:function\b|\([^)]*\)\s*(?::[^=]+)?=>|{_IDENT}\s*=>)"
)
_CLASS_DECL = re.compile(rf"\bclass\s+({_IDENT})")
_METHOD = re.compile(
    rf"^\s*(?:public\s+|private\s+|protected\s+|static\s+|readonly\s+|async\s+|get\s+|set\s+)*"
    rf"({_IDENT})\s*\([^;]*\)\s*(?::[^={{;]+)?\{{"
)
_CALL = re.compile(rf"\b({_IDENT})\s*\(")


def _brace_span(lines: list[str], start_idx: int) -> int:
    """Return the 0-based index of the line closing the first `{` at/after `start_idx` (inclusive).
    Falls back to `start_idx` when no brace balance is found."""
    depth = 0
    seen = False
    for i in range(start_idx, len(lines)):
        for ch in lines[i]:
            if ch == "{":
                depth += 1
                seen = True
            elif ch == "}":
                depth -= 1
                if seen and depth == 0:
                    return i
    return start_idx if not seen else len(lines) - 1


def _collect_calls(body_lines: list[str], exclude: set[str]) -> tuple[str, ...]:
    names: list[str] = []
    seen: set[str] = set()
    for line in body_lines:
        for m in _CALL.finditer(line):
            name = m.group(1)
            if name in _KEYWORDS or name in exclude:
                continue
            if name not in seen:
                seen.add(name)
                names.append(name)
    return tuple(names)


class TypeScriptParser:
    language = "typescript"

    def __init__(self, language: str = "typescript") -> None:
        self.language = language

    def parse(self, path: str, source: str) -> ParsedFile:
        lines = source.split("\n")
        functions: list[ParsedFunction] = []
        decl_names: set[str] = set()

        # Class ranges first, so methods can be attributed to their class as `Class.method`.
        class_ranges: list[tuple[str, int, int]] = []
        for i, line in enumerate(lines):
            cm = _CLASS_DECL.search(line)
            if cm:
                class_ranges.append((cm.group(1), i, _brace_span(lines, i)))

        def in_class(idx: int) -> str | None:
            for name, start, end in class_ranges:
                if start <= idx <= end:
                    return name
            return None

        for i, line in enumerate(lines):
            for pattern in (_FUNC_DECL, _ARROW_CONST):
                fm = pattern.search(line)
                if not fm:
                    continue
                name = fm.group(1)
                decl_names.add(name)
                end = _brace_span(lines, i)
                exported = "export" in line
                functions.append(
                    ParsedFunction(
                        name=name,
                        qualname=name,
                        start_line=i + 1,
                        end_line=end + 1,
                        visibility="public" if exported else "private",
                        calls=_collect_calls(lines[i : end + 1], {name}),
                    )
                )

        # Methods inside class bodies (skip the class declaration line itself).
        for cls_name, start, end in class_ranges:
            for i in range(start + 1, end + 1):
                mm = _METHOD.match(lines[i])
                if not mm:
                    continue
                name = mm.group(1)
                if name in _KEYWORDS or name in decl_names:
                    continue
                mend = _brace_span(lines, i)
                functions.append(
                    ParsedFunction(
                        name=name,
                        qualname=f"{cls_name}.{name}",
                        start_line=i + 1,
                        end_line=mend + 1,
                        visibility="private" if name.startswith("_") else "public",
                        calls=_collect_calls(lines[i : mend + 1], {name}),
                    )
                )

        functions.sort(key=lambda f: f.start_line)
        return ParsedFile(path=path, language=self.language, functions=tuple(functions))
