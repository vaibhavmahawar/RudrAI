import asyncio
import os

os.environ.setdefault("DATABASE_URL", "postgresql://x:y@localhost:5432/z")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379")
os.environ.setdefault("INTERNAL_TOKEN", "test-internal-token")

from app.core.config import Settings  # noqa: E402
from app.models.base import CompleteOptions, Message, ProviderNotConfigured  # noqa: E402
from app.models.mock import MockProvider  # noqa: E402
from app.models.registry import build_registry  # noqa: E402


def _settings(**overrides: object) -> Settings:
    base = {
        "DATABASE_URL": "postgresql://x:y@localhost:5432/z",
        "REDIS_URL": "redis://localhost:6379",
        "INTERNAL_TOKEN": "test-internal-token",
    }
    base.update(overrides)  # type: ignore[arg-type]
    # _env_file=None keeps the repo .env (which sets LOCAL_MODEL_BASE_URL) out of these tests so
    # provider registration is driven solely by the overrides above.
    return Settings(_env_file=None, **base)  # type: ignore[call-arg, arg-type]


def test_mock_completion_is_deterministic() -> None:
    provider = MockProvider()
    msgs = [Message(role="user", content="hello world")]
    a = asyncio.run(provider.complete("mock-1", msgs, CompleteOptions()))
    b = asyncio.run(provider.complete("mock-1", msgs, CompleteOptions()))
    assert a.content == b.content == "[mock:mock-1] hello world"
    assert a.provider == "mock"
    assert a.usage.completion_tokens > 0


def test_registry_defaults_to_mock_only_without_keys() -> None:
    registry = build_registry(_settings())
    assert registry.available() == ["mock"]
    assert registry.default == "mock"
    assert registry.resolve("mock-1").name == "mock"
    # Unknown model → default (mock) since no other provider is configured.
    assert registry.resolve("something-weird").name == "mock"


def test_registry_registers_configured_providers() -> None:
    registry = build_registry(_settings(OPENAI_API_KEY="sk-test", ANTHROPIC_API_KEY="ak-test"))
    assert set(registry.available()) == {"mock", "openai", "anthropic"}
    assert registry.resolve("gpt-4o").name == "openai"
    assert registry.resolve("claude-3-5-sonnet").name == "anthropic"


def test_unconfigured_provider_raises() -> None:
    registry = build_registry(_settings())
    try:
        registry.resolve("gpt-4o")
    except ProviderNotConfigured:
        return
    raise AssertionError("expected ProviderNotConfigured")
