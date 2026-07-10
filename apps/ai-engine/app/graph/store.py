"""GraphStore protocol (Level 10 §3–5). The sync service writes exclusively through this interface,
so the Neo4j driver is only imported by the concrete `Neo4jGraphStore` (lazily, at request time) and
unit tests can drive the pipeline with an in-memory fake."""

from __future__ import annotations

from typing import Any, Protocol


class GraphReader(Protocol):
    """Read side (Level 10 §6 / M13). Traversal + overview queries the Context Builder consumes;
    kept separate from the write `GraphStore` so read-only callers (and fakes) need not implement
    the sync surface."""

    def search(self, project_id: str, q: str, limit: int) -> list[dict[str, Any]]: ...

    def overview(self, project_id: str) -> dict[str, Any]: ...


class GraphStore(Protocol):
    def upsert_repository(
        self, project_id: str, repository_id: str, name: str, default_branch: str
    ) -> None: ...

    def get_file_hashes(self, project_id: str, repository_id: str) -> dict[str, str]:
        """Current `path -> hash` for the repo's File nodes (drives incremental skip)."""
        ...

    def upsert_file(
        self,
        project_id: str,
        repository_id: str,
        path: str,
        language: str,
        size: int,
        file_hash: str,
    ) -> None: ...

    def clear_file_functions(self, project_id: str, repository_id: str, path: str) -> None:
        """Detach-delete the Function nodes a file DEFINES, before re-inserting the current set."""
        ...

    def upsert_function(
        self,
        project_id: str,
        repository_id: str,
        path: str,
        signature_id: str,
        name: str,
        start_line: int,
        end_line: int,
        visibility: str,
    ) -> None: ...

    def replace_calls(self, project_id: str, signature_id: str, callee_names: list[str]) -> None:
        """Reset this function's CALLS edges, then link to project Functions matching the names."""
        ...

    def delete_file(self, project_id: str, repository_id: str, path: str) -> None:
        """Prune a file (and its Functions) that no longer exists in the tree."""
        ...
