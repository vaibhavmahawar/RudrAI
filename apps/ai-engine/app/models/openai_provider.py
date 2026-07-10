"""OpenAI + OpenAI-compatible (local) providers (Level 8 §2, Q4/T4).

Both speak the OpenAI Chat Completions / Embeddings wire format, so they share one client. Not
exercised in tests (no keys/network); the Mock provider covers the offline path.
"""

from __future__ import annotations

import asyncio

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
# Transient upstream statuses worth retrying (rate limits + gateway/server blips). 429 is common on
# free provider tiers under the multi-call tool loop.
_RETRY_STATUSES = frozenset({429, 500, 502, 503, 504})
_MAX_ATTEMPTS = 3
# Cap per-attempt backoff so a slow retry can't outlast the caller's HTTP timeout.
_MAX_BACKOFF_S = 6.0


def _backoff_seconds(res: httpx.Response, attempt: int) -> float:
    """Honour a numeric Retry-After when present; otherwise exponential (1s, 2s, 4s), capped."""
    retry_after = res.headers.get("retry-after")
    if retry_after:
        try:
            return min(float(retry_after), _MAX_BACKOFF_S)
        except ValueError:
            pass
    return min(2.0**attempt, _MAX_BACKOFF_S)


class _OpenAICompatible(ModelProvider):
    def __init__(self, name: str, base_url: str, api_key: str | None) -> None:
        self.name = name
        self._base_url = base_url.rstrip("/")
        self._headers = {"authorization": f"Bearer {api_key}"} if api_key else {}

    async def _post_with_retry(self, route: str, payload: dict[str, object]) -> httpx.Response:
        """POST with bounded backoff on transient statuses (429/5xx). Returns the final response;
        the caller maps a remaining >=400 to a ProviderError so error shapes stay consistent."""
        url = f"{self._base_url}{route}"
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            res = await client.post(url, json=payload, headers=self._headers)
            for attempt in range(_MAX_ATTEMPTS - 1):
                if res.status_code not in _RETRY_STATUSES:
                    break
                await asyncio.sleep(_backoff_seconds(res, attempt))
                res = await client.post(url, json=payload, headers=self._headers)
        return res

    async def complete(
        self, model: str, messages: list[Message], opts: CompleteOptions
    ) -> Completion:
        payload = {
            "model": model,
            "messages": [{"role": m.role, "content": m.content} for m in messages],
            "max_tokens": opts.max_tokens,
            "temperature": opts.temperature,
        }
        res = await self._post_with_retry("/chat/completions", payload)
        if res.status_code >= 400:
            raise ProviderError(f"{self.name} completion failed: {res.status_code}")
        data = res.json()
        choice = data["choices"][0]
        usage = data.get("usage", {})
        return Completion(
            model=data.get("model", model),
            content=choice["message"]["content"],
            provider=self.name,
            finish_reason=choice.get("finish_reason", "stop"),
            usage=Usage(
                prompt_tokens=usage.get("prompt_tokens", 0),
                completion_tokens=usage.get("completion_tokens", 0),
            ),
        )

    async def embed(self, texts: list[str]) -> list[list[float]]:
        payload: dict[str, object] = {"model": "text-embedding-3-small", "input": texts}
        res = await self._post_with_retry("/embeddings", payload)
        if res.status_code >= 400:
            raise ProviderError(f"{self.name} embed failed: {res.status_code}")
        return [item["embedding"] for item in res.json()["data"]]


class OpenAIProvider(_OpenAICompatible):
    def __init__(self, api_key: str, base_url: str | None = None) -> None:
        super().__init__("openai", base_url or "https://api.openai.com/v1", api_key)


class LocalProvider(_OpenAICompatible):
    """OpenAI-compatible local endpoint (e.g. Ollama). Key optional."""

    def __init__(self, base_url: str) -> None:
        super().__init__("local", base_url, api_key=None)
