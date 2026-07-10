"""Graph context builder (Level 8 §4, Level 10 §6). Given a requirement, pull a project overview and
the functions/files most relevant to it, within a small budget. Pure over a `GraphStore` so it is
testable offline; `open_graph_context` wraps it with a real Neo4j store and degrades to `None` when
the graph is unavailable — the graph enhances a step, it never blocks it."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from starlette.concurrency import run_in_threadpool

from app.core.config import Settings
from app.graph.store import GraphReader

MAX_KEYWORDS = 5
MAX_MATCHES = 12
TOP_FUNCTIONS = 5
_PER_KEYWORD = 5

# Small, deterministic stopword set — enough to keep keyword search from matching filler words.
_STOPWORDS = {
    "the", "a", "an", "and", "or", "for", "to", "of", "in", "on", "with", "add", "new", "make",
    "create", "build", "implement", "support", "using", "use", "that", "this", "into", "from",
    "as", "by", "is", "are", "be", "should", "must", "can", "will", "we", "it", "our",
}
_WORD = re.compile(r"[A-Za-z_][A-Za-z0-9_]{2,}")


@dataclass(frozen=True)
class GraphContext:
    overview: dict[str, Any]
    matches: list[dict[str, Any]]
    keywords: list[str]

    def is_empty(self) -> bool:
        functions = int(self.overview.get("functions", 0) or 0)
        files = int(self.overview.get("files", 0) or 0)
        return not self.matches and functions == 0 and files == 0

    def to_dict(self) -> dict[str, Any]:
        return {"overview": self.overview, "matches": self.matches, "keywords": self.keywords}


def extract_keywords(text: str) -> list[str]:
    """Ordered, de-duplicated significant tokens from the requirement (identifiers + words)."""
    seen: list[str] = []
    for match in _WORD.finditer(text):
        token = match.group(0)
        low = token.lower()
        if low in _STOPWORDS:
            continue
        if token not in seen:
            seen.append(token)
        if len(seen) >= MAX_KEYWORDS:
            break
    return seen


def build_graph_context(store: GraphReader, project_id: str, requirement: str) -> GraphContext:
    overview = store.overview(project_id)
    top = list(overview.get("topFunctions", []))[:TOP_FUNCTIONS]
    trimmed = {**overview, "topFunctions": top}

    keywords = extract_keywords(requirement)
    matches: list[dict[str, Any]] = []
    seen: set[tuple[Any, Any]] = set()
    for keyword in keywords:
        for hit in store.search(project_id, keyword, _PER_KEYWORD):
            key = (hit.get("kind"), hit.get("id"))
            if key in seen:
                continue
            seen.add(key)
            matches.append(hit)
            if len(matches) >= MAX_MATCHES:
                break
        if len(matches) >= MAX_MATCHES:
            break

    return GraphContext(overview=trimmed, matches=matches, keywords=keywords)


async def open_graph_context(
    settings: Settings, project_id: str, requirement: str
) -> GraphContext | None:
    """Build graph context against a real Neo4j store in a threadpool; `None` if unavailable."""
    from app.graph.neo4j_store import Neo4jGraphStore  # lazy: keeps the driver off the import path

    def _run() -> GraphContext | None:
        try:
            store = Neo4jGraphStore.from_settings(settings, ensure_indexes=False)
        except Exception:
            return None
        try:
            return build_graph_context(store, project_id, requirement)
        except Exception:
            return None
        finally:
            try:
                store.close()
            except Exception:
                pass

    return await run_in_threadpool(_run)
