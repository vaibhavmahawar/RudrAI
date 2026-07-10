"""Rendering for injected context (Level 8 §4/§8). Turns the Context Builder's graph payload into
compact prompt text plus provenance, shared by every graph-aware role (Architect, Backend, …)."""

from __future__ import annotations

from typing import Any


def format_graph_context(graph: dict[str, Any] | None) -> tuple[str, dict[str, Any]]:
    """Return (prompt_text, provenance) for a `{overview, matches, keywords}` graph payload."""
    if not graph:
        empty = {"files": 0, "functions": 0, "matches": 0, "keywords": []}
        return "(no graph context available)", empty

    overview = graph.get("overview", {}) or {}
    matches = graph.get("matches", []) or []
    keywords = graph.get("keywords", []) or []
    top = overview.get("topFunctions", []) or []

    lines = [
        f"files={overview.get('files', 0)} functions={overview.get('functions', 0)} "
        f"calls={overview.get('calls', 0)}",
    ]
    if top:
        lines.append("most-called functions:")
        lines += [f"- {fn.get('name')} (callers={fn.get('callers', 0)})" for fn in top]
    if matches:
        lines.append(f"relevant nodes for {keywords}:")
        lines += [f"- {m.get('kind')}: {m.get('name')}" for m in matches]

    provenance = {
        "files": overview.get("files", 0),
        "functions": overview.get("functions", 0),
        "matches": len(matches),
        "keywords": keywords,
    }
    return "\n".join(lines), provenance
