"""Real Neo4j integration for the graph store. Auto-skips when the `neo4j` driver isn't installed or
no database is reachable (same policy as the gateway's Postgres integration tests)."""

from __future__ import annotations

import os
from pathlib import Path

import pytest

neo4j = pytest.importorskip("neo4j")

from app.graph.models import signature_id  # noqa: E402
from app.graph.sync import GraphSyncService  # noqa: E402

NEO4J_URI = os.environ.get("NEO4J_URI", "bolt://localhost:7687")
NEO4J_USER = os.environ.get("NEO4J_USER", "neo4j")
NEO4J_PASSWORD = os.environ.get("NEO4J_PASSWORD", "rudra_dev_password")

PID = "itest-project"
RID = "itest-repo"


def _store_or_skip():
    from app.graph.neo4j_store import Neo4jGraphStore

    try:
        driver = neo4j.GraphDatabase.driver(NEO4J_URI, auth=(NEO4J_USER, NEO4J_PASSWORD))
        driver.verify_connectivity()
    except Exception as exc:  # noqa: BLE001 - any connectivity failure means "skip"
        pytest.skip(f"Neo4j not reachable: {exc}")
    store = Neo4jGraphStore(driver)
    store.ensure_indexes()
    return store


def test_sync_writes_and_prunes(tmp_path: Path) -> None:
    store = _store_or_skip()
    try:
        # clean any prior state for this test project
        with store._driver.session() as session:  # noqa: SLF001 - test cleanup
            session.run("MATCH (n {projectId: $pid}) DETACH DELETE n", pid=PID)

        (tmp_path / "a.py").write_text("def foo():\n    bar()\n\ndef bar():\n    pass\n")
        summary = GraphSyncService(store).sync(PID, RID, str(tmp_path), repository_name="acme/api")
        assert summary.files_changed == 1
        assert summary.functions_upserted == 2

        hashes = store.get_file_hashes(PID, RID)
        assert "a.py" in hashes

        os.remove(tmp_path / "a.py")
        summary2 = GraphSyncService(store).sync(PID, RID, str(tmp_path))
        assert summary2.files_deleted == 1
        assert store.get_file_hashes(PID, RID) == {}
    finally:
        store.close()


def test_read_traversals(tmp_path: Path) -> None:
    store = _store_or_skip()
    try:
        with store._driver.session() as session:  # noqa: SLF001 - test cleanup
            session.run("MATCH (n {projectId: $pid}) DETACH DELETE n", pid=PID)

        (tmp_path / "a.py").write_text("def foo():\n    bar()\n\ndef bar():\n    pass\n")
        GraphSyncService(store).sync(PID, RID, str(tmp_path), repository_name="acme/api")

        foo_sig = signature_id(RID, "a.py", "foo")
        bar_sig = signature_id(RID, "a.py", "bar")

        callees = store.callees(PID, foo_sig)
        assert any(row["signatureId"] == bar_sig for row in callees)

        callers = store.callers(PID, bar_sig)
        assert any(row["signatureId"] == foo_sig for row in callers)

        impact = store.impact(PID, bar_sig, 3)
        assert any(row["signatureId"] == foo_sig for row in impact)

        results = store.search(PID, "foo", 20)
        assert any(r["kind"] == "function" and r["name"] == "foo" for r in results)

        overview = store.overview(PID)
        assert overview["functions"] == 2
        assert overview["calls"] == 1
        assert overview["files"] == 1
    finally:
        store.close()
