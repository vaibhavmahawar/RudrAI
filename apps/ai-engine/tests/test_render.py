import os

os.environ.setdefault("DATABASE_URL", "postgresql://x:y@localhost:5432/z")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379")
os.environ["INTERNAL_TOKEN"] = "test-internal-token"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.prompts.render import MissingVariables, extract_variables, render  # noqa: E402

client = TestClient(app)
AUTH = {"x-internal-token": "test-internal-token"}


def test_extract_variables_is_ordered_and_deduped() -> None:
    assert extract_variables("Hi {{name}}, meet {{ name }} and {{ other }}") == ["name", "other"]
    assert extract_variables("no placeholders") == []


def test_render_is_deterministic() -> None:
    content = "Hello {{name}} from {{repo}}"
    variables = {"name": "Ada", "repo": "acme/api"}
    assert render(content, variables) == "Hello Ada from acme/api"
    assert render(content, variables) == render(content, variables)


def test_render_missing_variable_raises() -> None:
    with pytest.raises(MissingVariables) as exc:
        render("Hello {{name}}", {})
    assert exc.value.missing == ["name"]


def test_render_endpoint_requires_token() -> None:
    res = client.post("/internal/prompts/render", json={"content": "hi"})
    assert res.status_code == 401


def test_render_endpoint_ok() -> None:
    res = client.post(
        "/internal/prompts/render",
        headers=AUTH,
        json={"content": "Hello {{name}}", "variables": {"name": "Ada"}},
    )
    assert res.status_code == 200
    assert res.json() == {"rendered": "Hello Ada"}


def test_render_endpoint_missing_returns_422_with_names() -> None:
    res = client.post(
        "/internal/prompts/render",
        headers=AUTH,
        json={"content": "Hello {{name}}", "variables": {}},
    )
    assert res.status_code == 422
    assert res.json()["detail"]["missing"] == ["name"]
