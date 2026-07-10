import os

os.environ.setdefault("DATABASE_URL", "postgresql://x:y@localhost:5432/z")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379")
os.environ.setdefault("INTERNAL_TOKEN", "test-internal-token")

from typing import Any  # noqa: E402

from app.context.builder import build_graph_context, extract_keywords  # noqa: E402


class FakeStore:
    """In-memory GraphStore double: search matches any node whose name contains the keyword."""

    def __init__(self, nodes: list[dict[str, Any]]) -> None:
        self._nodes = nodes

    def overview(self, project_id: str) -> dict[str, Any]:
        top = [
            {"signatureId": f"s{i}", "name": n["name"], "callers": i}
            for i, n in enumerate(self._nodes)
        ]
        return {
            "files": 2 if self._nodes else 0,
            "functions": len(self._nodes),
            "calls": 3,
            "topFunctions": top,
        }

    def search(self, project_id: str, q: str, limit: int) -> list[dict[str, Any]]:
        hits = [n for n in self._nodes if q.lower() in n["name"].lower()]
        return hits[:limit]

    # Unused by the builder; present to satisfy the structural GraphStore contract.
    def callers(self, *a: Any, **k: Any) -> list[dict[str, Any]]:
        return []

    def callees(self, *a: Any, **k: Any) -> list[dict[str, Any]]:
        return []

    def impact(self, *a: Any, **k: Any) -> list[dict[str, Any]]:
        return []


def test_extract_keywords_drops_stopwords_and_dedupes() -> None:
    kws = extract_keywords("Add a webhook handler for the webhook subsystem")
    assert "webhook" in kws
    assert "handler" in kws
    assert "the" not in kws and "add" not in kws
    assert len(kws) == len(set(kws))


def test_build_graph_context_assembles_overview_and_deduped_matches() -> None:
    store = FakeStore(
        [
            {"kind": "function", "id": "s0", "name": "webhookHandler"},
            {"kind": "function", "id": "s1", "name": "webhookRouter"},
            {"kind": "function", "id": "s2", "name": "unrelated"},
        ]
    )
    ctx = build_graph_context(store, "p1", "Improve the webhook handler")  # type: ignore[arg-type]

    names = {m["name"] for m in ctx.matches}
    assert {"webhookHandler", "webhookRouter"} <= names
    assert "unrelated" not in names
    # de-duplicated across keywords ("webhook" + "handler" both hit webhookHandler once)
    ids = [m["id"] for m in ctx.matches]
    assert len(ids) == len(set(ids))
    assert ctx.overview["functions"] == 3
    assert not ctx.is_empty()


def test_empty_store_context_is_empty() -> None:
    ctx = build_graph_context(FakeStore([]), "p1", "anything")  # type: ignore[arg-type]
    assert ctx.is_empty()
