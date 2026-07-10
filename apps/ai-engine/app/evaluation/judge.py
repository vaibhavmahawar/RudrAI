"""LLM-as-judge (Level 11, M25). Stateless: given a rubric of criteria and a pre-rendered
transcript of a run's work, ask the model to score each criterion 0-5 with a rationale, then parse.

Parsing is defensive and offline-deterministic: only known criterion keys are kept, scores are
clamped to 0-5, and if the model returns nothing parseable every score is None (UNSCORED). The judge
never fabricates a number — the gateway turns an all-None result into the UNSCORED verdict."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from typing import Any

from app.models.base import CompleteOptions, Message, ModelProvider
from app.prompts.library import get_prompt
from app.prompts.render import render

_JSON_BLOCK = re.compile(r"\{.*\}", re.DOTALL)
_PROMPT_KEY = "judge.evaluate"


@dataclass(frozen=True)
class Criterion:
    key: str
    description: str = ""


@dataclass(frozen=True)
class CriterionScore:
    key: str
    score: float | None
    rationale: str


@dataclass(frozen=True)
class JudgeResult:
    scores: list[CriterionScore]
    summary: str
    prompt_key: str
    prompt_version: int
    provider: str
    model: str
    prompt_tokens: int
    completion_tokens: int


def _clamp_score(value: Any) -> float | None:
    try:
        num = float(value)
    except (TypeError, ValueError):
        return None
    return max(0.0, min(5.0, num))


def _parse(content: str, allowed: set[str]) -> tuple[dict[str, tuple[float | None, str]], str]:
    """Return `{key: (score, rationale)}` for known keys + the summary. Empty when unparseable."""
    match = _JSON_BLOCK.search(content)
    if not match:
        return {}, ""
    try:
        data: Any = json.loads(match.group(0))
    except (json.JSONDecodeError, ValueError):
        return {}, ""
    if not isinstance(data, dict):
        return {}, ""

    parsed: dict[str, tuple[float | None, str]] = {}
    raw = data.get("scores")
    if isinstance(raw, list):
        for item in raw:
            if not isinstance(item, dict):
                continue
            key = str(item.get("key", ""))
            if key not in allowed:
                continue
            rationale = str(item.get("rationale", "")).strip()[:1000]
            parsed[key] = (_clamp_score(item.get("score")), rationale)
    summary = str(data.get("summary", "")).strip()[:2000]
    return parsed, summary


def _format_criteria(criteria: list[Criterion]) -> str:
    lines = [f"- {c.key}{f' — {c.description}' if c.description else ''}" for c in criteria]
    return "\n".join(lines) or "- overall — overall quality of the work"


async def evaluate(
    provider: ModelProvider,
    model: str,
    criteria: list[Criterion],
    requirement: str,
    transcript: str,
    opts: CompleteOptions,
) -> JudgeResult:
    version, template = get_prompt(_PROMPT_KEY)
    prompt = render(
        template,
        {
            "criteria": _format_criteria(criteria),
            "requirement": requirement or "(no requirement provided)",
            "transcript": transcript or "(no work produced)",
        },
    )
    completion = await provider.complete(model, [Message(role="user", content=prompt)], opts)

    allowed = {c.key for c in criteria}
    parsed, summary = _parse(completion.content, allowed)
    scores = []
    for c in criteria:
        score, rationale = parsed.get(c.key, (None, ""))
        scores.append(CriterionScore(key=c.key, score=score, rationale=rationale))
    return JudgeResult(
        scores=scores,
        summary=summary,
        prompt_key=_PROMPT_KEY,
        prompt_version=version,
        provider=completion.provider,
        model=completion.model,
        prompt_tokens=completion.usage.prompt_tokens,
        completion_tokens=completion.usage.completion_tokens,
    )
