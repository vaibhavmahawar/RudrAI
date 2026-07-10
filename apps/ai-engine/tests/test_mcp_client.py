import httpx

from app.tools.mcp_client import McpClient, ToolRunResult


def _client(handler: object) -> McpClient:
    transport = httpx.MockTransport(handler)  # type: ignore[arg-type]
    return McpClient("http://mcp:4100", "tok", transport=transport)


def test_discover_sends_token_and_parses_tools() -> None:
    seen: dict[str, str] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["token"] = request.headers.get("x-internal-token", "")
        return httpx.Response(200, json={"tools": [{"name": "mock.echo"}]})

    import asyncio

    tools = asyncio.run(_client(handler).discover())
    assert seen["url"] == "http://mcp:4100/internal/tools"
    assert seen["token"] == "tok"
    assert tools[0]["name"] == "mock.echo"


def test_run_tool_maps_result() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url).endswith("/internal/tools/run")
        return httpx.Response(
            200,
            json={"status": "SUCCEEDED", "output": {"echoed": "hi"}, "latencyMs": 4},
        )

    import asyncio

    res = asyncio.run(
        _client(handler).run_tool("s1", "mock.echo", {"text": "hi"}, ["mock:echo"])
    )
    assert isinstance(res, ToolRunResult)
    assert res.status == "SUCCEEDED"
    assert res.output == {"echoed": "hi"}
    assert res.latency_ms == 4


def test_run_tool_raises_on_error_status() -> None:
    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, text="nope")

    import asyncio

    from app.tools.mcp_client import McpError

    try:
        asyncio.run(_client(handler).run_tool("s1", "mock.echo", {}, []))
    except McpError:
        return
    raise AssertionError("expected McpError")
