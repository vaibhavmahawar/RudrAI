"""Language-agnostic parse result + sync summary types (Level 10 §3–5)."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass


@dataclass(frozen=True)
class ParsedFunction:
    """A function/method extracted from a file. `qualname` disambiguates methods/nested defs and is
    what `signatureId` is derived from (stable across line moves). `calls` are unresolved callee
    names (resolved to `Function` nodes by name at write time — best-effort per Level 10)."""

    name: str
    qualname: str
    start_line: int
    end_line: int
    visibility: str  # "public" | "private"
    calls: tuple[str, ...] = ()


@dataclass(frozen=True)
class ParsedFile:
    path: str
    language: str
    functions: tuple[ParsedFunction, ...] = ()


@dataclass
class SyncSummary:
    files_scanned: int = 0
    files_changed: int = 0
    files_deleted: int = 0
    functions_upserted: int = 0

    def as_dict(self) -> dict[str, int]:
        return {
            "filesScanned": self.files_scanned,
            "filesChanged": self.files_changed,
            "filesDeleted": self.files_deleted,
            "functionsUpserted": self.functions_upserted,
        }


@dataclass(frozen=True)
class FunctionRecord:
    """A function ready to write: parse result + its computed signatureId and owning file path."""

    signature_id: str
    path: str
    fn: ParsedFunction


def content_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def signature_id(repository_id: str, path: str, qualname: str) -> str:
    raw = f"{repository_id}:{path}:{qualname}"
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()  # noqa: S324 (identity, not security)


# Directories never worth parsing; kept small and language-agnostic.
IGNORED_DIRS: frozenset[str] = frozenset(
    {".git", "node_modules", ".venv", "venv", "dist", "build", "__pycache__", ".rudra-workspaces"}
)

# path suffix → language label on File nodes.
LANGUAGE_BY_SUFFIX: dict[str, str] = {
    ".py": "python",
    ".ts": "typescript",
    ".tsx": "typescript",
    ".js": "javascript",
    ".jsx": "javascript",
}

MAX_FILE_BYTES = 1024 * 1024


def detect_language(path: str) -> str | None:
    for suffix, lang in LANGUAGE_BY_SUFFIX.items():
        if path.endswith(suffix):
            return lang
    return None
