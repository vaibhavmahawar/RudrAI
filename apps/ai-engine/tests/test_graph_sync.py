from __future__ import annotations

import os
from collections import defaultdict
from pathlib import Path

from app.graph.models import signature_id
from app.graph.sync import GraphSyncService

PID = "prj1"
RID = "repo1"


class FakeStore:
    """In-memory GraphStore mirroring the Neo4j MERGE semantics closely enough to assert sync."""

    def __init__(self) -> None:
        self.repos: dict[str, dict[str, str]] = {}
        self.files: dict[tuple[str, str], dict[str, object]] = {}
        self.functions: dict[str, dict[str, object]] = {}
        self.file_functions: dict[tuple[str, str], set[str]] = defaultdict(set)
        self.calls: dict[str, set[str]] = defaultdict(set)
        self.name_index: dict[tuple[str, str], set[str]] = defaultdict(set)

    def upsert_repository(self, project_id, repository_id, name, default_branch) -> None:
        self.repos[repository_id] = {"name": name, "branch": default_branch}

    def get_file_hashes(self, project_id, repository_id) -> dict[str, str]:
        return {
            path: str(meta["hash"])
            for (rid, path), meta in self.files.items()
            if rid == repository_id
        }

    def upsert_file(self, project_id, repository_id, path, language, size, file_hash) -> None:
        self.files[(repository_id, path)] = {
            "hash": file_hash,
            "language": language,
            "size": size,
        }

    def clear_file_functions(self, project_id, repository_id, path) -> None:
        for sig in self.file_functions[(repository_id, path)]:
            fn = self.functions.pop(sig, None)
            if fn:
                self.name_index[(project_id, str(fn["name"]))].discard(sig)
            self.calls.pop(sig, None)
        self.file_functions[(repository_id, path)] = set()

    def upsert_function(
        self, project_id, repository_id, path, signature, name, start_line, end_line, visibility
    ) -> None:
        self.functions[signature] = {"name": name, "path": path, "visibility": visibility}
        self.file_functions[(repository_id, path)].add(signature)
        self.name_index[(project_id, name)].add(signature)

    def replace_calls(self, project_id, signature, callee_names) -> None:
        self.calls[signature] = set()
        for nm in callee_names:
            for target in self.name_index.get((project_id, nm), set()):
                if target != signature:
                    self.calls[signature].add(target)

    def delete_file(self, project_id, repository_id, path) -> None:
        self.clear_file_functions(project_id, repository_id, path)
        self.files.pop((repository_id, path), None)
        self.file_functions.pop((repository_id, path), None)


def _write(root: Path, rel: str, content: str) -> None:
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


def _sync(store: FakeStore, root: Path):
    return GraphSyncService(store).sync(PID, RID, str(root), repository_name="acme/api")


def test_initial_sync_creates_files_functions_and_calls(tmp_path: Path) -> None:
    _write(tmp_path, "a.py", "def foo():\n    bar()\n\ndef bar():\n    pass\n")
    _write(tmp_path, "ignored/notcode.md", "# doc")
    _write(tmp_path, "node_modules/dep.py", "def dep():\n    pass\n")

    store = FakeStore()
    summary = _sync(store, tmp_path)

    assert summary.files_scanned == 1  # only a.py (md skipped, node_modules ignored)
    assert summary.files_changed == 1
    assert summary.functions_upserted == 2

    foo_sig = signature_id(RID, "a.py", "foo")
    bar_sig = signature_id(RID, "a.py", "bar")
    assert store.calls[foo_sig] == {bar_sig}


def test_second_sync_no_changes_is_noop(tmp_path: Path) -> None:
    _write(tmp_path, "a.py", "def foo():\n    pass\n")
    store = FakeStore()
    _sync(store, tmp_path)

    summary = _sync(store, tmp_path)
    assert summary.files_scanned == 1
    assert summary.files_changed == 0
    assert summary.functions_upserted == 0


def test_editing_a_file_reparses_only_it(tmp_path: Path) -> None:
    _write(tmp_path, "a.py", "def foo():\n    pass\n")
    _write(tmp_path, "b.py", "def keep():\n    pass\n")
    store = FakeStore()
    _sync(store, tmp_path)

    _write(tmp_path, "a.py", "def foo():\n    pass\n\ndef added():\n    pass\n")
    summary = _sync(store, tmp_path)

    assert summary.files_changed == 1
    assert summary.functions_upserted == 2  # foo + added (a.py re-parsed wholesale)
    assert signature_id(RID, "a.py", "added") in store.functions


def test_deleting_a_file_prunes_its_nodes(tmp_path: Path) -> None:
    _write(tmp_path, "a.py", "def foo():\n    pass\n")
    _write(tmp_path, "b.py", "def bar():\n    pass\n")
    store = FakeStore()
    _sync(store, tmp_path)

    os.remove(tmp_path / "a.py")
    summary = _sync(store, tmp_path)

    assert summary.files_deleted == 1
    assert (RID, "a.py") not in store.files
    assert signature_id(RID, "a.py", "foo") not in store.functions
    assert (RID, "b.py") in store.files


def test_cross_file_calls_resolve_after_full_pass(tmp_path: Path) -> None:
    _write(tmp_path, "caller.py", "def caller():\n    callee()\n")
    _write(tmp_path, "callee.py", "def callee():\n    pass\n")
    store = FakeStore()
    _sync(store, tmp_path)

    caller_sig = signature_id(RID, "caller.py", "caller")
    callee_sig = signature_id(RID, "callee.py", "callee")
    assert store.calls[caller_sig] == {callee_sig}
