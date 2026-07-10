"""DevOps role (Level 11 §4). Generates CI/CD pipelines, Dockerfiles, and deploy configuration by
writing files through the `fs` tools, and can open a pull request via `github.openPR` when a branch
with the changes already exists on the remote (M21 PR flow). A `CodingRole` with an expanded
allowlist + a hook that surfaces the opened PR.

Note: automatic commit/branch/push from the workspace is NOT implemented — the workspace is a bare
directory (repo clone/push is deferred, Level 9 MCP1 / M12 D4). `github.openPR` therefore succeeds
only against an already-pushed head branch; end-to-end auto-PR awaits a git-push capability."""

from __future__ import annotations

from app.roles.coding import CodingRole
from app.tools.tool_loop import LoopResult


class DevOpsRole(CodingRole):
    role_type = "DEVOPS"
    prompt_key = "devops.deploy"
    default_title = "Set up CI/CD and deploy config"
    allowed_tools = {
        "fs.read",
        "fs.list",
        "fs.search",
        "fs.write",
        "github.readRepo",
        "github.openPR",
    }
    permissions = ["fs:read", "fs:write", "github:read", "github:pr"]

    def write_guard(self, path: str) -> str | None:
        # DevOps runs after the build and may only ADD deploy/CI files, never app source or config.
        low = path.lower().replace("\\", "/")
        base = low.rsplit("/", 1)[-1]
        allowed = (
            low.startswith(".github/")
            or "/.github/" in low
            or low.startswith("k8s/")
            or low.startswith("kubernetes/")
            or low.startswith("deploy/")
            or low.startswith(".gitlab")
            or base in {"dockerfile", ".dockerignore", "docker-compose.yml", "docker-compose.yaml"}
            or base.endswith((".yml", ".yaml"))
            or base in {"procfile", "fly.toml", "render.yaml", "vercel.json", "netlify.toml"}
        )
        if allowed:
            return None
        return (
            "DevOps may only create CI/deploy files (Dockerfile, .github/*, k8s/*, *.yml, deploy "
            "manifests). Do NOT edit application source, package.json, or build config."
        )

    def _augment_output(self, loop: LoopResult, output: dict[str, object]) -> dict[str, object]:
        pull_request = None
        for inv in loop.invocations:
            if inv.tool == "github.openPR" and inv.status == "SUCCEEDED":
                result = inv.output if isinstance(inv.output, dict) else {}
                pull_request = {"number": result.get("number"), "url": result.get("url")}
        output["pullRequest"] = pull_request
        return output
