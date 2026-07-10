"""LanguageParser protocol (Level 10 §5). Implementations extract a `ParsedFile` from source.

Milestone 12 ships a stdlib Python parser (`ast`) and a heuristic TS/JS parser (regex). Either can
be swapped for a tree-sitter-backed parser later behind this same protocol (Level 10 KG1) without
any change to the sync/store layers.
"""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from app.graph.models import ParsedFile


@runtime_checkable
class LanguageParser(Protocol):
    language: str

    def parse(self, path: str, source: str) -> ParsedFile: ...
