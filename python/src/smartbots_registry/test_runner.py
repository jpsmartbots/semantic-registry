from __future__ import annotations

from typing import Any, Dict, List, Optional, TypedDict

from pydantic import Field, ValidationError

from .load import LoadedRegistry
from .schema import ContextObject, ObjectStatus, SchemaError, StripModel, issues_from


class GoldenExpects(StripModel):
    object: str = Field(min_length=1)
    contains: List[str] = Field(default_factory=list)
    status: Optional[ObjectStatus] = None


class GoldenCase(StripModel):
    question: str = Field(min_length=1)
    expects: GoldenExpects


class _Suite(StripModel):
    cases: List[GoldenCase]


def parse_golden_suite(raw: Any) -> List[GoldenCase]:
    """A list of cases, or `{ cases: [...] }`."""
    try:
        if isinstance(raw, list):
            return [GoldenCase.model_validate(c) for c in raw]
        if isinstance(raw, dict):
            return _Suite.model_validate(raw).cases
    except ValidationError as err:
        raise SchemaError(issues_from(err)) from None
    raise SchemaError([{"path": [], "message": "Invalid input"}])


class GoldenResult(TypedDict):
    question: str
    object: str
    passed: bool
    failures: List[str]


def _authored_text(obj: ContextObject) -> str:
    return "\n".join([obj.label, obj.definition, *obj.synonyms, *obj.counter_examples, *obj.examples]).lower()


def run_golden(loaded: LoadedRegistry, cases: List[GoldenCase], corpus_by_id: Optional[Dict[str, str]] = None) -> List[GoldenResult]:
    """Run golden cases deterministically (no LLM)."""
    results: List[GoldenResult] = []
    for c in cases:
        failures: List[str] = []
        obj = loaded.index.get(c.expects.object)
        if not obj:
            failures.append(f"object '{c.expects.object}' not found in registry")
            results.append({"question": c.question, "object": c.expects.object, "passed": False, "failures": failures})
            continue
        if c.expects.status and obj.status != c.expects.status:
            failures.append(f"status is '{obj.status}', expected '{c.expects.status}'")
        text = ((corpus_by_id or {}).get(obj.id) or _authored_text(obj)).lower()
        for term in c.expects.contains:
            if term.lower() not in text:
                failures.append(f'expected to contain "{term}"')
        results.append({"question": c.question, "object": c.expects.object, "passed": not failures, "failures": failures})
    return results
