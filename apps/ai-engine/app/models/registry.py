"""Provider registry (Level 8 §2): map a model id → provider by prefix, config-driven.

Only providers whose credentials are configured are registered; the Mock provider is always
present so the stack runs offline. A model that resolves to an unconfigured provider raises
`ProviderNotConfigured` (surfaced as HTTP 400).
"""

from __future__ import annotations

from app.core.config import Settings
from app.models.anthropic_provider import AnthropicProvider
from app.models.base import (
    CompleteOptions,
    Completion,
    Message,
    ModelProvider,
    ProviderError,
    ProviderNotConfigured,
)
from app.models.bedrock_provider import BedrockProvider
from app.models.mock import MockProvider
from app.models.openai_provider import LocalProvider, OpenAIProvider

_OPENAI_PREFIXES = ("gpt", "o1", "chatgpt", "text-embedding")
_ANTHROPIC_PREFIXES = ("claude",)
_LOCAL_PREFIXES = ("local/", "ollama/")


def _provider_for_model(model: str) -> str:
    m = model.lower()
    if m.startswith("mock"):
        return "mock"
    if m.startswith(_ANTHROPIC_PREFIXES):
        return "anthropic"
    if m.startswith(_LOCAL_PREFIXES):
        return "local"
    if m.startswith(_OPENAI_PREFIXES):
        return "openai"
    return ""  # unknown → fall back to default


class FallbackProvider(ModelProvider):
    """Tries an ordered list of ``(provider, model)`` entries, advancing to the next on any
    ``ProviderError`` (e.g. an exhausted Groq 429 → Bedrock). Each entry may pin its own model id;
    ``None`` means 'use the model id the caller passed in'. The served ``Completion.provider`` still
    names the backend that actually answered, so the UI shows which link of the chain responded."""

    name = "fallback"

    def __init__(self, entries: list[tuple[ModelProvider, str | None]]) -> None:
        if not entries:
            raise ValueError("FallbackProvider needs at least one entry")
        self._entries = entries

    async def complete(
        self, model: str, messages: list[Message], opts: CompleteOptions
    ) -> Completion:
        last_exc: ProviderError | None = None
        for provider, override in self._entries:
            try:
                return await provider.complete(override or model, messages, opts)
            except ProviderError as exc:
                last_exc = exc
        raise last_exc or ProviderError("no fallback provider succeeded")

    async def embed(self, texts: list[str]) -> list[list[float]]:
        last_exc: ProviderError | None = None
        for provider, _ in self._entries:
            try:
                return await provider.embed(texts)
            except ProviderError as exc:
                last_exc = exc
        raise last_exc or ProviderError("no fallback provider succeeded")


class ProviderRegistry:
    def __init__(self, providers: dict[str, ModelProvider], default: str) -> None:
        self._providers = providers
        self._default = default

    def available(self) -> list[str]:
        return sorted(self._providers)

    @property
    def default(self) -> str:
        return self._default

    def resolve(self, model: str) -> ModelProvider:
        target = _provider_for_model(model) or self._default
        provider = self._providers.get(target)
        if provider is None:
            raise ProviderNotConfigured(
                f"Model '{model}' needs the '{target}' provider, which is not configured."
            )
        return provider


def build_registry(settings: Settings) -> ProviderRegistry:
    """Mock is always available; hosted/local providers require their credentials."""
    providers: dict[str, ModelProvider] = {"mock": MockProvider()}
    if settings.openai_api_key:
        providers["openai"] = OpenAIProvider(settings.openai_api_key, settings.openai_base_url)
    if settings.anthropic_api_key:
        providers["anthropic"] = AnthropicProvider(settings.anthropic_api_key)
    if settings.local_model_base_url:
        providers["local"] = LocalProvider(settings.local_model_base_url)
    if settings.aws_bearer_token_bedrock and settings.bedrock_region:
        providers["bedrock"] = BedrockProvider(
            settings.aws_bearer_token_bedrock, settings.bedrock_region
        )

    # Fall back to mock if the configured default provider has no credentials.
    default = (
        settings.default_model_provider
        if settings.default_model_provider in providers
        else "mock"
    )

    # Build an ordered failover chain. The OpenAI-compatible primary (OpenAI/Groq/local) uses the
    # caller-supplied model id; Bedrock pins its own Converse model id. Only when the chain has 2+
    # links do we route the default through it — single-provider setups keep their prior behaviour
    # (and existing tests) unchanged.
    chain: list[tuple[ModelProvider, str | None]] = []
    if "openai" in providers:
        chain.append((providers["openai"], None))
    if "bedrock" in providers:
        chain.append(
            (providers["bedrock"], settings.bedrock_agent_model_id or settings.bedrock_model_id)
        )
    if settings.default_model_provider == "bedrock":
        chain.sort(key=lambda e: 0 if e[0].name == "bedrock" else 1)
    if len(chain) >= 2:
        providers["fallback"] = FallbackProvider(chain)
        default = "fallback"

    return ProviderRegistry(providers, default=default)
