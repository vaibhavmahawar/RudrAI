"""Python parser via the stdlib `ast` (accurate, offline). Extracts functions/methods (with a
dotted qualname), their line span and visibility, and the callee names referenced in each body."""

from __future__ import annotations

import ast

from app.graph.models import ParsedFile, ParsedFunction


class _FunctionCollector(ast.NodeVisitor):
    def __init__(self) -> None:
        self.functions: list[ParsedFunction] = []
        self._scope: list[str] = []

    def _visit_function(self, node: ast.FunctionDef | ast.AsyncFunctionDef) -> None:
        qualname = ".".join([*self._scope, node.name])
        calls = _collect_calls(node)
        self.functions.append(
            ParsedFunction(
                name=node.name,
                qualname=qualname,
                start_line=node.lineno,
                end_line=getattr(node, "end_lineno", node.lineno) or node.lineno,
                visibility="private" if node.name.startswith("_") else "public",
                calls=calls,
            )
        )
        self._scope.append(node.name)
        for child in node.body:
            self.visit(child)
        self._scope.pop()

    def visit_FunctionDef(self, node: ast.FunctionDef) -> None:  # noqa: N802 (ast API)
        self._visit_function(node)

    def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> None:  # noqa: N802
        self._visit_function(node)

    def visit_ClassDef(self, node: ast.ClassDef) -> None:  # noqa: N802
        self._scope.append(node.name)
        for child in node.body:
            self.visit(child)
        self._scope.pop()


def _collect_calls(node: ast.AST) -> tuple[str, ...]:
    names: list[str] = []
    for sub in ast.walk(node):
        if isinstance(sub, ast.Call):
            func = sub.func
            if isinstance(func, ast.Name):
                names.append(func.id)
            elif isinstance(func, ast.Attribute):
                names.append(func.attr)
    # dedupe preserving order
    seen: set[str] = set()
    ordered: list[str] = []
    for n in names:
        if n not in seen:
            seen.add(n)
            ordered.append(n)
    return tuple(ordered)


class PythonParser:
    language = "python"

    def parse(self, path: str, source: str) -> ParsedFile:
        try:
            tree = ast.parse(source)
        except SyntaxError:
            # A file that doesn't parse still exists in the graph — just with no functions.
            return ParsedFile(path=path, language=self.language, functions=())
        collector = _FunctionCollector()
        collector.visit(tree)
        return ParsedFile(path=path, language=self.language, functions=tuple(collector.functions))
