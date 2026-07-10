"""The single model abstraction (Level 8 §2).

All model access goes through `ModelProvider`; switching provider/model is config, not code.
Concrete providers live alongside this module and are wired by the registry.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal, Protocol, runtime_checkable

Role = Literal["system", "user", "assistant"]


@dataclass(frozen=True)
class Message:
    role: Role
    content: str


@dataclass(frozen=True)
class Usage:
    prompt_tokens: int = 0
    completion_tokens: int = 0

    @property
    def total_tokens(self) -> int:
        return self.prompt_tokens + self.completion_tokens


@dataclass(frozen=True)
class Completion:
    model: str
    content: str
    provider: str
    finish_reason: str = "stop"
    usage: Usage = field(default_factory=Usage)


@dataclass(frozen=True)
class CompleteOptions:
    max_tokens: int = 512
    temperature: float = 0.0


class ProviderError(Exception):
    """Base for provider-layer failures (mapped to HTTP by the API layer)."""


class ProviderNotConfigured(ProviderError):
    """Raised when a model resolves to a provider whose credentials are absent."""


@runtime_checkable
class ModelProvider(Protocol):
    """Every provider implements this. Async so the API layer can stream/await uniformly."""

    name: str

    async def complete(
        self, model: str, messages: list[Message], opts: CompleteOptions
    ) -> Completion: ...

    async def embed(self, texts: list[str]) -> list[list[float]]: ...
