import asyncio
import os

os.environ.setdefault("DATABASE_URL", "postgresql://x:y@localhost:5432/z")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379")
os.environ.setdefault("INTERNAL_TOKEN", "test-internal-token")

from app.models.base import CompleteOptions, Completion, Message, Usage  # noqa: E402
from app.roles.base import DEFAULT_FLOW, RoleContext  # noqa: E402
from app.roles.generic import GenericRole  # noqa: E402
from app.roles.planner import PlannerRole  # noqa: E402
from app.roles.registry import resolve_role  # noqa: E402


class FakeProvider:
    name = "fake"

    def __init__(self, content: str) -> None:
        self._content = content

    async def complete(
        self, model: str, messages: list[Message], opts: CompleteOptions
    ) -> Completion:
        return Completion(
            model=model, content=self._content, provider=self.name, usage=Usage(1, 1)
        )

    async def embed(self, texts: list[str]) -> list[list[float]]:
        return [[0.0] for _ in texts]


def _plan(result_output: dict) -> list[dict]:
    return result_output["plan"]


def test_planner_parses_a_valid_model_plan() -> None:
    content = 'prose {"plan":[{"roleType":"BACKEND","title":"Do it"},{"roleType":"nope"}]} end'
    provider = FakeProvider(content)
    result = asyncio.run(
        PlannerRole().run(provider, "m", RoleContext(requirement="build x"), CompleteOptions())
    )
    plan = _plan(result.output)
    assert [s["roleType"] for s in plan] == ["BACKEND"]
    assert plan[0]["title"] == "Do it"
    assert result.prompt_key == "planner.plan"


def test_planner_honors_role_flow_over_the_model() -> None:
    provider = FakeProvider('{"plan":[{"roleType":"BACKEND","title":"ignored"}]}')
    result = asyncio.run(
        PlannerRole().run(
            provider,
            "m",
            RoleContext(requirement="x", role_flow=["QA", "DOCS", "PLANNER", "bogus"]),
            CompleteOptions(),
        )
    )
    # PLANNER and unknown roles are stripped; order preserved.
    assert [s["roleType"] for s in _plan(result.output)] == ["QA", "DOCS"]


def test_planner_falls_back_to_default_flow_on_unparseable_output() -> None:
    provider = FakeProvider("[mock:m] build x")  # not a plan → default flow
    result = asyncio.run(
        PlannerRole().run(provider, "m", RoleContext(requirement="x"), CompleteOptions())
    )
    assert [s["roleType"] for s in _plan(result.output)] == list(DEFAULT_FLOW)


def test_generic_role_returns_content() -> None:
    provider = FakeProvider("here is the backend code")
    result = asyncio.run(
        GenericRole("BACKEND").run(
            provider, "m", RoleContext(requirement="x", title="Implement"), CompleteOptions()
        )
    )
    assert result.output == {"content": "here is the backend code"}
    assert result.prompt_key == "role.generic"


def test_resolve_role() -> None:
    assert isinstance(resolve_role("PLANNER"), PlannerRole)
    # All role types are real as of M21; unknown types still raise (per-type coverage lives in
    # test_roles_devops.py::test_all_role_types_resolve_to_real_roles).
    assert resolve_role("backend").role_type == "BACKEND"
    try:
        resolve_role("nope")
    except KeyError:
        return
    raise AssertionError("expected KeyError for unknown role")
