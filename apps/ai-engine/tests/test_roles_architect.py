import asyncio
import os

os.environ.setdefault("DATABASE_URL", "postgresql://x:y@localhost:5432/z")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379")
os.environ.setdefault("INTERNAL_TOKEN", "test-internal-token")

from app.models.base import CompleteOptions, Completion, Message, Usage  # noqa: E402
from app.roles.architect import ArchitectRole  # noqa: E402
from app.roles.base import RoleContext  # noqa: E402


class FakeProvider:
    name = "fake"

    def __init__(self, content: str) -> None:
        self._content = content
        self.last_prompt = ""

    async def complete(
        self, model: str, messages: list[Message], opts: CompleteOptions
    ) -> Completion:
        self.last_prompt = messages[-1].content
        return Completion(
            model=model, content=self._content, provider=self.name, usage=Usage(1, 1)
        )

    async def embed(self, texts: list[str]) -> list[list[float]]:
        return [[0.0] for _ in texts]


GRAPH = {
    "overview": {
        "files": 1,
        "functions": 2,
        "calls": 1,
        "topFunctions": [{"name": "handler", "callers": 3}],
    },
    "matches": [{"kind": "function", "name": "webhookHandler", "id": "s1"}],
    "keywords": ["webhook"],
}


def test_architect_parses_a_design_block() -> None:
    content = 'Summary. {"design": {"summary": "s", "components": [], "adrs": [], "risks": []}}'
    provider = FakeProvider(content)
    result = asyncio.run(
        ArchitectRole().run(
            provider, "m", RoleContext(requirement="x", graph_context=GRAPH), CompleteOptions()
        )
    )
    assert result.output["design"] == {"summary": "s", "components": [], "adrs": [], "risks": []}
    assert result.output["contextUsed"]["matches"] == 1
    assert result.prompt_key == "architect.design"
    assert result.reasoning_summary.endswith("(structured).")


def test_architect_falls_back_to_prose_without_json() -> None:
    provider = FakeProvider("[mock:m] just prose, no json")
    result = asyncio.run(
        ArchitectRole().run(provider, "m", RoleContext(requirement="x"), CompleteOptions())
    )
    assert result.output["design"] is None
    assert result.output["content"] == "[mock:m] just prose, no json"
    assert result.output["contextUsed"]["matches"] == 0


def test_architect_injects_graph_context_into_prompt() -> None:
    provider = FakeProvider("ok")
    asyncio.run(
        ArchitectRole().run(
            provider, "m", RoleContext(requirement="x", graph_context=GRAPH), CompleteOptions()
        )
    )
    assert "webhookHandler" in provider.last_prompt


def test_architect_needs_graph_flag() -> None:
    assert ArchitectRole().needs_graph is True
