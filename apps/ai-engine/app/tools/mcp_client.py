"""Client for the mcp-runtime internal tool seam (Level 6 §6.2, Level 9).

ai-engine never executes tools itself — it discovers and requests them here. The multi-role
orchestrator (Milestone 14) is the caller; M9 wires and tests the seam. All calls carry
`X-Internal-Token`; mcp-runtime is never internet-facing.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import httpx

_TIMEOUT = httpx.Timeout(30.0, connect=5.0)


class McpError(Exception):
    """mcp-runtime was unreachable or returned a non-2xx response."""


@dataclass(frozen=True)
class ToolRunResult:
    status: str  # SUCCEEDED | FAILED | TIMEOUT | DENIED
    output: Any
    latency_ms: int
    error: str | None = None


class McpClient:
    def __init__(
        self,
        base_url: str,
        internal_token: str,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._base_url = base_url.rstrip("/")
        self._headers = {"x-internal-token": internal_token}
        self._transport = transport

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(timeout=_TIMEOUT, transport=self._transport)

    async def discover(self) -> list[dict[str, Any]]:
        """List available tool descriptors (for presenting tools to the model, Level 8 §6)."""
        async with self._client() as client:
            res = await client.get(f"{self._base_url}/internal/tools", headers=self._headers)
        if res.status_code >= 400:
            raise McpError(f"tool discovery failed: {res.status_code}")
        return list(res.json()["tools"])

    async def run_tool(
        self,
        run_step_id: str,
        tool_name: str,
        input: dict[str, Any],
        permissions: list[str],
    ) -> ToolRunResult:
        """Execute a tool; returns the typed result (including DENIED/TIMEOUT/FAILED)."""
        payload = {
            "runStepId": run_step_id,
            "toolName": tool_name,
            "input": input,
            "permissions": permissions,
        }
        async with self._client() as client:
            res = await client.post(
                f"{self._base_url}/internal/tools/run", json=payload, headers=self._headers
            )
        if res.status_code >= 400:
            raise McpError(f"tool run failed: {res.status_code}")
        body = res.json()
        return ToolRunResult(
            status=body["status"],
            output=body.get("output"),
            latency_ms=int(body.get("latencyMs", 0)),
            error=body.get("error"),
        )
