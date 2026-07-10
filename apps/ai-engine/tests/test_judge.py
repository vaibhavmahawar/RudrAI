import asyncio

from app.evaluation.judge import Criterion, evaluate
from app.models.base import CompleteOptions, Completion, Message, Usage


class ScriptedProvider:
    name = "scripted"

    def __init__(self, content: str) -> None:
        self._content = content

    async def complete(
        self, model: str, messages: list[Message], opts: CompleteOptions
    ) -> Completion:
        return Completion(model=model, content=self._content, provider=self.name, usage=Usage(1, 1))

    async def embed(self, texts: list[str]) -> list[list[float]]:  # pragma: no cover
        return []


CRITERIA = [Criterion(key="correctness", description="meets req"), Criterion(key="clarity")]


def _run(content: str):
    provider = ScriptedProvider(content)
    return asyncio.run(
        evaluate(provider, "m", CRITERIA, "Build X", "PLANNER did stuff", CompleteOptions())
    )


def test_parses_scores_and_keeps_only_known_keys() -> None:
    content = (
        'Here is my assessment. {"scores": ['
        '{"key": "correctness", "score": 4, "rationale": "solid"},'
        '{"key": "clarity", "score": 5, "rationale": "clear"},'
        '{"key": "bogus", "score": 1, "rationale": "ignored"}'
        '], "summary": "good overall"}'
    )
    result = _run(content)
    by_key = {s.key: s for s in result.scores}
    assert set(by_key) == {"correctness", "clarity"}  # unknown key dropped
    assert by_key["correctness"].score == 4
    assert by_key["clarity"].score == 5
    assert result.summary == "good overall"
    assert result.prompt_key == "judge.evaluate"


def test_clamps_out_of_range_scores() -> None:
    content = '{"scores": [{"key": "correctness", "score": 9}, {"key": "clarity", "score": -3}]}'
    by_key = {s.key: s.score for s in _run(content).scores}
    assert by_key["correctness"] == 5.0
    assert by_key["clarity"] == 0.0


def test_unparseable_content_yields_all_none() -> None:
    result = _run("[mock:m] no json here")
    assert all(s.score is None for s in result.scores)
    assert result.summary == ""
    # Every criterion is still represented (as unscored).
    assert [s.key for s in result.scores] == ["correctness", "clarity"]
