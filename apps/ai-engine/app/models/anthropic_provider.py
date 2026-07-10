"""Anthropic provider (Level 8 §2, Q4). Messages API wire format.

Not exercised in tests (no keys/network). Embeddings are not offered by Anthropic, so `embed`
raises — callers route embeddings to OpenAI/Local per the registry.
"""

from __future__ import annotations

import httpx

from app.models.base import (
    CompleteOptions,
    Completion,
    Message,
    ModelProvider,
    ProviderError,
    Usage,
)

_TIMEOUT = httpx.Timeout(30.0, connect=5.0)
_API_VERSION = "2023-06-01"


class AnthropicProvider(ModelProvider):
    def __init__(self, api_key: str) -> None:
        self.name = "anthropic"
        self._headers = {
            "x-api-key": api_key,
            "anthropic-version": _API_VERSION,
            "content-type": "application/json",
        }

    async def complete(
        self, model: str, messages: list[Message], opts: CompleteOptions
    ) -> Completion:
        system = "\n".join(m.content for m in messages if m.role == "system")
        turns = [
            {"role": m.role, "content": m.content} for m in messages if m.role != "system"
        ]
        payload: dict[str, object] = {
            "model": model,
            "messages": turns,
            "max_tokens": opts.max_tokens,
            "temperature": opts.temperature,
        }
        if system:
            payload["system"] = system
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            res = await client.post(
                "https://api.anthropic.com/v1/messages", json=payload, headers=self._headers
            )
        if res.status_code >= 400:
            raise ProviderError(f"anthropic completion failed: {res.status_code}")
        data = res.json()
        content = "".join(
            block.get("text", "")
            for block in data.get("content", [])
            if block.get("type") == "text"
        )
        usage = data.get("usage", {})
        return Completion(
            model=data.get("model", model),
            content=content,
            provider=self.name,
            finish_reason=data.get("stop_reason", "stop") or "stop",
            usage=Usage(
                prompt_tokens=usage.get("input_tokens", 0),
                completion_tokens=usage.get("output_tokens", 0),
            ),
        )

    async def embed(self, texts: list[str]) -> list[list[float]]:
        raise ProviderError("anthropic does not provide embeddings")
