import os

os.environ.setdefault("DATABASE_URL", "postgresql://x:y@localhost:5432/z")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379")
os.environ["INTERNAL_TOKEN"] = "test-internal-token"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

client = TestClient(app)
AUTH = {"x-internal-token": "test-internal-token"}


def test_models_requires_internal_token() -> None:
    assert client.get("/internal/models").status_code == 401
    assert client.get("/internal/models", headers={"x-internal-token": "wrong"}).status_code == 401


def test_list_models_with_token() -> None:
    res = client.get("/internal/models", headers=AUTH)
    assert res.status_code == 200
    body = res.json()
    assert "mock" in body["providers"]
    assert body["default"] == "mock"


def test_complete_with_mock_provider() -> None:
    res = client.post(
        "/internal/models/complete",
        headers=AUTH,
        json={"model": "mock-1", "messages": [{"role": "user", "content": "ping"}]},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["provider"] == "mock"
    assert body["content"] == "[mock:mock-1] ping"
    assert body["usage"]["completion_tokens"] >= 1


def test_complete_requires_token() -> None:
    res = client.post(
        "/internal/models/complete",
        json={"model": "mock-1", "messages": [{"role": "user", "content": "ping"}]},
    )
    assert res.status_code == 401


def test_unconfigured_provider_returns_400() -> None:
    res = client.post(
        "/internal/models/complete",
        headers=AUTH,
        json={"model": "gpt-4o", "messages": [{"role": "user", "content": "ping"}]},
    )
    assert res.status_code == 400
