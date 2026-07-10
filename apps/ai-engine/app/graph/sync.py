"""Incremental graph sync (Level 10 §5). Walk a working tree, diff files by content hash against
the graph, upsert changed files/functions, resolve CALLS in a second pass, and prune deleted files.
Synchronous by design (the route offloads it to a threadpool); driven through GraphStore."""

from __future__ import annotations

import os
from dataclasses import dataclass

from app.graph.models import (
    IGNORED_DIRS,
    MAX_FILE_BYTES,
    ParsedFile,
    SyncSummary,
    content_hash,
    detect_language,
    signature_id,
)
from app.graph.parser import parse_source
from app.graph.store import GraphStore


@dataclass(frozen=True)
class _Changed:
    path: str
    parsed: ParsedFile


class GraphSyncService:
    def __init__(self, store: GraphStore) -> None:
        self._store = store

    def sync(
        self,
        project_id: str,
        repository_id: str,
        root_path: str,
        repository_name: str = "",
        default_branch: str = "main",
    ) -> SyncSummary:
        summary = SyncSummary()
        self._store.upsert_repository(
            project_id, repository_id, repository_name or repository_id, default_branch
        )
        existing = self._store.get_file_hashes(project_id, repository_id)
        seen: set[str] = set()
        changed: list[_Changed] = []

        # Pass 1: files + functions (so pass-2 CALLS can resolve callees defined later in the run).
        for rel, abs_path in _walk_sources(root_path):
            seen.add(rel)
            try:
                raw = _read_text(abs_path)
            except OSError:
                continue
            if raw is None:
                continue
            summary.files_scanned += 1
            file_hash = content_hash(raw)
            if existing.get(rel) == file_hash:
                continue

            parsed = parse_source(rel, raw) or ParsedFile(
                path=rel, language=detect_language(rel) or "unknown"
            )
            self._store.upsert_file(
                project_id, repository_id, rel, parsed.language, len(raw.encode("utf-8")), file_hash
            )
            self._store.clear_file_functions(project_id, repository_id, rel)
            for fn in parsed.functions:
                self._store.upsert_function(
                    project_id,
                    repository_id,
                    rel,
                    signature_id(repository_id, rel, fn.qualname),
                    fn.name,
                    fn.start_line,
                    fn.end_line,
                    fn.visibility,
                )
            summary.files_changed += 1
            summary.functions_upserted += len(parsed.functions)
            changed.append(_Changed(path=rel, parsed=parsed))

        # Prune files that vanished from the tree.
        for path in existing:
            if path not in seen:
                self._store.delete_file(project_id, repository_id, path)
                summary.files_deleted += 1

        # Pass 2: CALLS edges (resolved by name against the now-complete graph).
        for change in changed:
            for fn in change.parsed.functions:
                self._store.replace_calls(
                    project_id,
                    signature_id(repository_id, change.path, fn.qualname),
                    list(fn.calls),
                )

        return summary


def _walk_sources(root_path: str) -> list[tuple[str, str]]:
    """Yield `(relpath, abspath)` for supported source files, skipping ignored dirs."""
    out: list[tuple[str, str]] = []
    for dirpath, dirnames, filenames in os.walk(root_path):
        dirnames[:] = [d for d in dirnames if d not in IGNORED_DIRS]
        for filename in filenames:
            if detect_language(filename) is None:
                continue
            abs_path = os.path.join(dirpath, filename)
            rel = os.path.relpath(abs_path, root_path)
            out.append((rel.replace(os.sep, "/"), abs_path))
    out.sort()
    return out


def _read_text(abs_path: str) -> str | None:
    if os.path.getsize(abs_path) > MAX_FILE_BYTES:
        return None
    with open(abs_path, encoding="utf-8", errors="strict") as fh:
        try:
            return fh.read()
        except UnicodeDecodeError:
            return None
