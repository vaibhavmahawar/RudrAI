"""Deterministic, offline provider (Level 14 §deterministic seams).

Lets the whole stack run and demo without any API keys or network. Output is a pure function of
the input, so it is safe for tests and reproducible for evals.
"""

from __future__ import annotations

import hashlib

from app.models.base import CompleteOptions, Completion, Message, ModelProvider, Usage


def _word_count(text: str) -> int:
    return len(text.split())


class MockProvider(ModelProvider):
    name = "mock"

    async def complete(
        self, model: str, messages: list[Message], opts: CompleteOptions
    ) -> Completion:
        last_user = next(
            (m.content for m in reversed(messages) if m.role == "user"),
            "",
        )
        content = f"[mock:{model}] {last_user}".strip()
        if opts.max_tokens and len(content.split()) > opts.max_tokens:
            content = " ".join(content.split()[: opts.max_tokens])
        prompt_tokens = sum(_word_count(m.content) for m in messages)
        return Completion(
            model=model,
            content=content,
            provider=self.name,
            finish_reason="stop",
            usage=Usage(prompt_tokens=prompt_tokens, completion_tokens=_word_count(content)),
        )

    async def embed(self, texts: list[str]) -> list[list[float]]:
        # Deterministic pseudo-embeddings from a hash; fixed 1536 dims (Level 8 DB1).
        vectors: list[list[float]] = []
        for text in texts:
            digest = hashlib.sha256(text.encode("utf-8")).digest()
            seed = list(digest)
            vectors.append([seed[i % len(seed)] / 255.0 for i in range(1536)])
        return vectors
