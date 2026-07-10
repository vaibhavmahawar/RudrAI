import os

os.environ.setdefault("DATABASE_URL", "postgresql://x:y@localhost:5432/z")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379")
os.environ["INTERNAL_TOKEN"] = "test-internal-token"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.roles.base import DEFAULT_FLOW  # noqa: E402

client = TestClient(app)
AUTH = {"x-internal-token": "test-internal-token"}


def test_agents_step_requires_token() -> None:
    res = client.post(
        "/internal/agents/step",
        json={"role_type": "PLANNER", "model": "mock", "requirement": "x"},
    )
    assert res.status_code == 401


def test_planner_step_returns_default_flow_with_mock() -> None:
    res = client.post(
        "/internal/agents/step",
        headers=AUTH,
        json={"role_type": "PLANNER", "model": "mock", "requirement": "Build a notifier"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["role_type"] == "PLANNER"
    assert [s["roleType"] for s in body["output"]["plan"]] == list(DEFAULT_FLOW)
    assert body["prompt_key"] == "planner.plan"
    assert body["provider"] == "mock"


def test_planner_step_honors_role_flow() -> None:
    res = client.post(
        "/internal/agents/step",
        headers=AUTH,
        json={
            "role_type": "PLANNER",
            "model": "mock",
            "requirement": "x",
            "role_flow": ["BACKEND", "QA"],
        },
    )
    assert res.status_code == 200
    assert [s["roleType"] for s in res.json()["output"]["plan"]] == ["BACKEND", "QA"]


def test_devops_step_makes_no_tool_calls_without_run_step_id() -> None:
    res = client.post(
        "/internal/agents/step",
        headers=AUTH,
        json={
            "role_type": "DEVOPS",
            "model": "mock",
            "requirement": "Add a CI pipeline",
            "title": "Implement",
            "plan": [{"role_type": "DEVOPS", "title": "Implement"}],
            "prior_steps": [
                {"role_type": "ARCHITECT", "title": "Design", "output": {"content": "d"}}
            ],
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["role_type"] == "DEVOPS"
    assert body["prompt_key"] == "devops.deploy"
    assert body["output"]["files"] == []
    assert body["output"]["toolCalls"] == 0
    assert body["output"]["pullRequest"] is None


def test_architect_step_returns_design_output_without_graph() -> None:
    # No project_id -> no Neo4j call; the Architect degrades to empty context and still runs.
    res = client.post(
        "/internal/agents/step",
        headers=AUTH,
        json={
            "role_type": "ARCHITECT",
            "model": "mock",
            "requirement": "Design a webhook subsystem",
            "title": "Design",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["role_type"] == "ARCHITECT"
    assert body["prompt_key"] == "architect.design"
    assert "content" in body["output"]
    assert body["output"]["design"] is None  # mock echo isn't valid design JSON
    assert body["output"]["contextUsed"]["matches"] == 0


def test_backend_step_makes_no_tool_calls_without_run_step_id() -> None:
    # No run_step_id -> the tool loop answers in one turn; mcp-runtime is never contacted.
    res = client.post(
        "/internal/agents/step",
        headers=AUTH,
        json={
            "role_type": "BACKEND",
            "model": "mock",
            "requirement": "Add a /health route",
            "title": "Implement",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["role_type"] == "BACKEND"
    assert body["prompt_key"] == "backend.implement"
    assert body["output"]["files"] == []
    assert body["output"]["toolCalls"] == 0


def test_qa_step_makes_no_tool_calls_without_run_step_id() -> None:
    res = client.post(
        "/internal/agents/step",
        headers=AUTH,
        json={
            "role_type": "QA",
            "model": "mock",
            "requirement": "Add tests for the health route",
            "title": "Test",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["role_type"] == "QA"
    assert body["prompt_key"] == "qa.test"
    assert body["output"]["toolCalls"] == 0
    assert body["output"]["testRuns"] == []
    assert body["output"]["passed"] is False


def test_security_step_returns_empty_findings_with_mock() -> None:
    res = client.post(
        "/internal/agents/step",
        headers=AUTH,
        json={
            "role_type": "SECURITY",
            "model": "mock",
            "requirement": "Review the auth module",
            "title": "Review",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["role_type"] == "SECURITY"
    assert body["prompt_key"] == "security.review"
    assert body["output"]["findings"] == []
    assert body["output"]["toolCalls"] == 0


def test_unknown_role_type_is_400() -> None:
    res = client.post(
        "/internal/agents/step",
        headers=AUTH,
        json={"role_type": "WIZARD", "model": "mock", "requirement": "x"},
    )
    assert res.status_code == 400
