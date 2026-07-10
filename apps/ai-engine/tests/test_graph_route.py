import os

os.environ.setdefault("DATABASE_URL", "postgresql://x:y@localhost:5432/z")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379")
os.environ["INTERNAL_TOKEN"] = "test-internal-token"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

client = TestClient(app)
AUTH = {"x-internal-token": "test-internal-token"}


def test_graph_sync_requires_token() -> None:
    res = client.post(
        "/internal/graph/sync", json={"project_id": "p", "repository_id": "r"}
    )
    assert res.status_code == 401


def test_graph_sync_missing_workspace_is_404() -> None:
    # No workspace dir → 404 before the Neo4j driver is ever imported (offline-safe).
    res = client.post(
        "/internal/graph/sync",
        headers=AUTH,
        json={"project_id": "does-not-exist-xyz", "repository_id": "r1"},
    )
    assert res.status_code == 404


def test_graph_read_endpoints_require_token() -> None:
    # The token dependency runs before the handler, so these never import the Neo4j driver.
    for path in (
        "/internal/graph/search?projectId=p&q=x",
        "/internal/graph/overview?projectId=p",
        "/internal/graph/functions/sig1/callers?projectId=p",
        "/internal/graph/functions/sig1/callees?projectId=p",
        "/internal/graph/functions/sig1/impact?projectId=p",
    ):
        assert client.get(path).status_code == 401


def test_graph_search_missing_query_is_422() -> None:
    # Validation (missing q) fails before the handler body → no Neo4j import needed.
    res = client.get("/internal/graph/search?projectId=p", headers=AUTH)
    assert res.status_code == 422
