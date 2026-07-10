"""Parser dispatch by language (Level 10 §5). `parse_source` returns a `ParsedFile` or None when the
path isn't a supported source file."""

from __future__ import annotations

from app.graph.models import ParsedFile, detect_language
from app.graph.parser.base import LanguageParser
from app.graph.parser.python_parser import PythonParser
from app.graph.parser.typescript_parser import TypeScriptParser

_PARSERS: dict[str, LanguageParser] = {
    "python": PythonParser(),
    "typescript": TypeScriptParser("typescript"),
    "javascript": TypeScriptParser("javascript"),
}


def parse_source(path: str, source: str) -> ParsedFile | None:
    language = detect_language(path)
    if language is None:
        return None
    parser = _PARSERS.get(language)
    if parser is None:
        return None
    return parser.parse(path, source)


__all__ = ["LanguageParser", "PythonParser", "TypeScriptParser", "parse_source"]
