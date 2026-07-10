import os

os.environ.setdefault("DATABASE_URL", "postgresql://x:y@localhost:5432/z")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379")
os.environ["INTERNAL_TOKEN"] = "test-internal-token"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

client = TestClient(app)
AUTH = {"x-internal-token": "test-internal-token"}


def test_embeddings_requires_token() -> None:
    res = client.post("/internal/embeddings", json={"model": "mock", "texts": ["hi"]})
    assert res.status_code == 401


def test_embeddings_mock_returns_1536_dim_vectors() -> None:
    res = client.post(
        "/internal/embeddings",
        headers=AUTH,
        json={"model": "mock", "texts": ["hello", "world"]},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["provider"] == "mock"
    assert body["dim"] == 1536
    assert len(body["vectors"]) == 2
    assert len(body["vectors"][0]) == 1536


def test_embeddings_are_deterministic() -> None:
    payload = {"model": "mock", "texts": ["stable input"]}
    a = client.post("/internal/embeddings", headers=AUTH, json=payload).json()
    b = client.post("/internal/embeddings", headers=AUTH, json=payload).json()
    assert a["vectors"] == b["vectors"]


def test_embeddings_unconfigured_provider_is_400() -> None:
    # `text-embedding-3-small` resolves to OpenAI, which has no key in tests → not configured.
    res = client.post(
        "/internal/embeddings",
        headers=AUTH,
        json={"model": "text-embedding-3-small", "texts": ["hi"]},
    )
    assert res.status_code == 400
