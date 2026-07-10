"""Neo4j-backed GraphStore (Level 10 §5–6). Idempotent Cypher `MERGE` on key properties so re-runs
converge; parameterized read traversals for M13. Imported lazily by the graph routes — never at
`app.main` import — so the offline test suite and every other router load without the driver."""

from __future__ import annotations

from types import TracebackType
from typing import Any

from neo4j import Driver, GraphDatabase

from app.core.config import Settings
from app.graph.store import GraphStore


class Neo4jGraphStore(GraphStore):
    def __init__(self, driver: Driver) -> None:
        self._driver = driver

    @classmethod
    def from_settings(cls, settings: Settings, ensure_indexes: bool = True) -> Neo4jGraphStore:
        driver = GraphDatabase.driver(
            settings.neo4j_uri, auth=(settings.neo4j_user, settings.neo4j_password)
        )
        store = cls(driver)
        if ensure_indexes:
            store.ensure_indexes()
        return store

    def close(self) -> None:
        self._driver.close()

    def __enter__(self) -> Neo4jGraphStore:
        return self

    def __exit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: TracebackType | None,
    ) -> None:
        self.close()

    def ensure_indexes(self) -> None:
        stmts = [
            "CREATE INDEX file_key IF NOT EXISTS FOR (f:File) ON (f.projectId, f.path)",
            "CREATE INDEX fn_sig IF NOT EXISTS FOR (fn:Function) ON (fn.signatureId)",
            "CREATE INDEX fn_name IF NOT EXISTS FOR (fn:Function) ON (fn.projectId, fn.name)",
            "CREATE INDEX repo_key IF NOT EXISTS FOR (r:Repository) ON (r.repositoryId)",
        ]
        with self._driver.session() as session:
            for stmt in stmts:
                session.run(stmt)

    def upsert_repository(
        self, project_id: str, repository_id: str, name: str, default_branch: str
    ) -> None:
        with self._driver.session() as session:
            session.run(
                """
                MERGE (r:Repository {repositoryId: $rid, projectId: $pid})
                SET r.name = $name, r.defaultBranch = $branch, r.updatedAt = timestamp()
                """,
                rid=repository_id,
                pid=project_id,
                name=name,
                branch=default_branch,
            )

    def get_file_hashes(self, project_id: str, repository_id: str) -> dict[str, str]:
        with self._driver.session() as session:
            result = session.run(
                """
                MATCH (r:Repository {repositoryId: $rid, projectId: $pid})-[:CONTAINS]->(f:File)
                RETURN f.path AS path, f.hash AS hash
                """,
                rid=repository_id,
                pid=project_id,
            )
            return {record["path"]: record["hash"] for record in result}

    def upsert_file(
        self,
        project_id: str,
        repository_id: str,
        path: str,
        language: str,
        size: int,
        file_hash: str,
    ) -> None:
        with self._driver.session() as session:
            session.run(
                """
                MERGE (r:Repository {repositoryId: $rid, projectId: $pid})
                MERGE (f:File {path: $path, repositoryId: $rid, projectId: $pid})
                SET f.language = $lang, f.size = $size, f.hash = $hash, f.updatedAt = timestamp()
                MERGE (r)-[:CONTAINS]->(f)
                """,
                rid=repository_id,
                pid=project_id,
                path=path,
                lang=language,
                size=size,
                hash=file_hash,
            )

    def clear_file_functions(self, project_id: str, repository_id: str, path: str) -> None:
        with self._driver.session() as session:
            session.run(
                """
                MATCH (f:File {path: $path, repositoryId: $rid, projectId: $pid})
                      -[:DEFINES]->(fn:Function)
                DETACH DELETE fn
                """,
                rid=repository_id,
                pid=project_id,
                path=path,
            )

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
    ) -> None:
        with self._driver.session() as session:
            session.run(
                """
                MATCH (f:File {path: $path, repositoryId: $rid, projectId: $pid})
                MERGE (fn:Function {signatureId: $sig, projectId: $pid})
                SET fn.name = $name, fn.startLine = $sl, fn.endLine = $el,
                    fn.visibility = $vis, fn.updatedAt = timestamp()
                MERGE (f)-[:DEFINES]->(fn)
                """,
                rid=repository_id,
                pid=project_id,
                path=path,
                sig=signature_id,
                name=name,
                sl=start_line,
                el=end_line,
                vis=visibility,
            )

    def replace_calls(self, project_id: str, signature_id: str, callee_names: list[str]) -> None:
        with self._driver.session() as session:
            session.run(
                """
                MATCH (fn:Function {signatureId: $sig, projectId: $pid})-[c:CALLS]->()
                DELETE c
                """,
                sig=signature_id,
                pid=project_id,
            )
            if not callee_names:
                return
            session.run(
                """
                MATCH (fn:Function {signatureId: $sig, projectId: $pid})
                UNWIND $names AS nm
                MATCH (callee:Function {projectId: $pid, name: nm})
                WHERE callee.signatureId <> $sig
                MERGE (fn)-[:CALLS]->(callee)
                """,
                sig=signature_id,
                pid=project_id,
                names=callee_names,
            )

    def delete_file(self, project_id: str, repository_id: str, path: str) -> None:
        with self._driver.session() as session:
            session.run(
                """
                MATCH (f:File {path: $path, repositoryId: $rid, projectId: $pid})
                OPTIONAL MATCH (f)-[:DEFINES]->(fn:Function)
                DETACH DELETE fn, f
                """,
                rid=repository_id,
                pid=project_id,
                path=path,
            )

    # ---- Read traversals (Level 10 §6, Milestone 13). Client-ready camelCase shapes. ----

    def search(self, project_id: str, q: str, limit: int) -> list[dict[str, Any]]:
        limit = max(1, min(int(limit), 50))
        with self._driver.session() as session:
            fns = session.run(
                """
                MATCH (fn:Function {projectId: $pid})
                WHERE toLower(fn.name) CONTAINS toLower($q)
                OPTIONAL MATCH (fl:File {projectId: $pid})-[:DEFINES]->(fn)
                RETURN 'function' AS kind, fn.signatureId AS id, fn.name AS name, fl.path AS path
                ORDER BY fn.name
                LIMIT $limit
                """,
                pid=project_id,
                q=q,
                limit=limit,
            ).data()
            files = session.run(
                """
                MATCH (fl:File {projectId: $pid})
                WHERE toLower(fl.path) CONTAINS toLower($q)
                RETURN 'file' AS kind, fl.path AS id, fl.path AS name, fl.path AS path
                ORDER BY fl.path
                LIMIT $limit
                """,
                pid=project_id,
                q=q,
                limit=limit,
            ).data()
        return (fns + files)[:limit]

    def callers(self, project_id: str, signature_id: str) -> list[dict[str, Any]]:
        with self._driver.session() as session:
            return session.run(
                """
                MATCH (c:Function {projectId: $pid})-[:CALLS]->
                      (f:Function {signatureId: $sig, projectId: $pid})
                OPTIONAL MATCH (fl:File {projectId: $pid})-[:DEFINES]->(c)
                RETURN c.signatureId AS signatureId, c.name AS name,
                       c.visibility AS visibility, fl.path AS path
                ORDER BY c.name
                """,
                pid=project_id,
                sig=signature_id,
            ).data()

    def callees(self, project_id: str, signature_id: str) -> list[dict[str, Any]]:
        with self._driver.session() as session:
            return session.run(
                """
                MATCH (f:Function {signatureId: $sig, projectId: $pid})-[:CALLS]->
                      (c:Function {projectId: $pid})
                OPTIONAL MATCH (fl:File {projectId: $pid})-[:DEFINES]->(c)
                RETURN c.signatureId AS signatureId, c.name AS name,
                       c.visibility AS visibility, fl.path AS path
                ORDER BY c.name
                """,
                pid=project_id,
                sig=signature_id,
            ).data()

    def impact(self, project_id: str, signature_id: str, depth: int) -> list[dict[str, Any]]:
        # depth is clamped and interpolated: a variable-length bound can't be a bound parameter.
        depth = max(1, min(int(depth), 5))
        with self._driver.session() as session:
            return session.run(
                f"""
                MATCH p = (caller:Function {{projectId: $pid}})-[:CALLS*1..{depth}]->
                          (f:Function {{signatureId: $sig, projectId: $pid}})
                WITH caller, min(length(p)) AS distance
                OPTIONAL MATCH (fl:File {{projectId: $pid}})-[:DEFINES]->(caller)
                RETURN caller.signatureId AS signatureId, caller.name AS name,
                       fl.path AS path, distance
                ORDER BY distance, caller.name
                """,
                pid=project_id,
                sig=signature_id,
            ).data()

    def overview(self, project_id: str) -> dict[str, Any]:
        with self._driver.session() as session:
            files = session.run(
                "MATCH (f:File {projectId: $pid}) RETURN count(f) AS c", pid=project_id
            ).single()
            functions = session.run(
                "MATCH (fn:Function {projectId: $pid}) RETURN count(fn) AS c", pid=project_id
            ).single()
            calls = session.run(
                """
                MATCH (:Function {projectId: $pid})-[r:CALLS]->(:Function {projectId: $pid})
                RETURN count(r) AS c
                """,
                pid=project_id,
            ).single()
            top = session.run(
                """
                MATCH (fn:Function {projectId: $pid})
                OPTIONAL MATCH (c:Function {projectId: $pid})-[:CALLS]->(fn)
                RETURN fn.signatureId AS signatureId, fn.name AS name, count(c) AS callers
                ORDER BY callers DESC, fn.name
                LIMIT 10
                """,
                pid=project_id,
            ).data()
        return {
            "files": files["c"] if files else 0,
            "functions": functions["c"] if functions else 0,
            "calls": calls["c"] if calls else 0,
            "topFunctions": top,
        }
