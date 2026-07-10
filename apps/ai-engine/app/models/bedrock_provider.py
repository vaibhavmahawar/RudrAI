"""Amazon Bedrock provider via the Converse API + API-key bearer token (Level 8 §2).

Bedrock is not OpenAI-wire-compatible for Nova/Anthropic models, so we speak the Converse REST
contract directly: ``POST /model/{modelId}/converse`` with an ``Authorization: Bearer <api-key>``
header, where the key is AWS's ``AWS_BEARER_TOKEN_BEDROCK`` token. Primarily wired as a fallback so
a run survives a rate-limited primary (e.g. Groq 429). Embeddings are not supported here — those
stay on the configured embedding path (mock/OpenAI).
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

# Converse can be slower than chat endpoints; give it headroom but keep it bounded.
_TIMEOUT = httpx.Timeout(60.0, connect=5.0)
_RETRY_STATUSES = frozenset({429, 500, 502, 503, 504})
_MAX_ATTEMPTS = 3
_MAX_BACKOFF_S = 6.0


def _backoff_seconds(res: httpx.Response, attempt: int) -> float:
    retry_after = res.headers.get("retry-after")
    if retry_after:
        try:
            return min(float(retry_after), _MAX_BACKOFF_S)
        except ValueError:
            pass
    return min(2.0**attempt, _MAX_BACKOFF_S)


class BedrockProvider(ModelProvider):
    name = "bedrock"

    def __init__(self, api_key: str, region: str) -> None:
        self._base_url = f"https://bedrock-runtime.{region}.amazonaws.com"
        self._headers = {
            "authorization": f"Bearer {api_key}",
            "content-type": "application/json",
        }

    async def complete(
        self, model: str, messages: list[Message], opts: CompleteOptions
    ) -> Completion:
        # Converse takes system prompts in a dedicated field; user/assistant turns carry content
        # blocks. Our loop only emits user/assistant, but handle "system" defensively.
        system = [{"text": m.content} for m in messages if m.role == "system"]
        turns = [
            {"role": m.role, "content": [{"text": m.content}]}
            for m in messages
            if m.role != "system"
        ]
        payload: dict[str, object] = {
            "messages": turns,
            "inferenceConfig": {
                "maxTokens": opts.max_tokens,
                "temperature": opts.temperature,
            },
        }
        if system:
            payload["system"] = system

        url = f"{self._base_url}/model/{model}/converse"
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            res = await client.post(url, json=payload, headers=self._headers)
            for attempt in range(_MAX_ATTEMPTS - 1):
                if res.status_code not in _RETRY_STATUSES:
                    break
                await asyncio.sleep(_backoff_seconds(res, attempt))
                res = await client.post(url, json=payload, headers=self._headers)
        if res.status_code >= 400:
            raise ProviderError(f"{self.name} completion failed: {res.status_code}")

        data = res.json()
        blocks = data.get("output", {}).get("message", {}).get("content", [])
        content = "".join(b["text"] for b in blocks if isinstance(b, dict) and "text" in b)
        usage = data.get("usage", {})
        return Completion(
            model=model,
            content=content,
            provider=self.name,
            finish_reason=data.get("stopReason", "stop"),
            usage=Usage(
                prompt_tokens=usage.get("inputTokens", 0),
                completion_tokens=usage.get("outputTokens", 0),
            ),
        )

    async def embed(self, texts: list[str]) -> list[list[float]]:
        raise ProviderError("bedrock provider does not support embeddings")
