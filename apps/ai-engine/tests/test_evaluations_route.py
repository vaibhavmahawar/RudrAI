import os

os.environ.setdefault("DATABASE_URL", "postgresql://x:y@localhost:5432/z")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379")
os.environ["INTERNAL_TOKEN"] = "test-internal-token"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

client = TestClient(app)
AUTH = {"x-internal-token": "test-internal-token"}


def test_judge_requires_token() -> None:
    res = client.post("/internal/evaluations/judge", json={"model": "mock", "criteria": []})
    assert res.status_code == 401


def test_judge_is_unscored_with_mock() -> None:
    # The mock echoes the prompt (angle-bracket contract is invalid JSON) -> every score is null.
    res = client.post(
        "/internal/evaluations/judge",
        headers=AUTH,
        json={
            "model": "mock",
            "requirement": "Build a notifier",
            "transcript": "PLANNER planned the work.",
            "criteria": [
                {"key": "correctness", "description": "meets the requirement"},
                {"key": "clarity", "description": "clear output"},
            ],
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert [s["key"] for s in body["scores"]] == ["correctness", "clarity"]
    assert all(s["score"] is None for s in body["scores"])
    assert body["prompt_key"] == "judge.evaluate"
    assert body["provider"] == "mock"


def test_judge_unknown_provider_is_400() -> None:
    res = client.post(
        "/internal/evaluations/judge",
        headers=AUTH,
        json={"model": "gpt-4o", "criteria": [{"key": "correctness"}]},
    )
    # openai provider not configured in the test env -> 400
    assert res.status_code == 400
