from __future__ import annotations

from typing import Iterable, Literal, Optional, TypedDict

Severity = Literal["error", "warning"]


class Problem(TypedDict, total=False):
    severity: Severity
    code: str
    message: str
    objectId: str
    file: str


def problem(severity: Severity, code: str, message: str, *, objectId: Optional[str] = None, file: Optional[str] = None) -> Problem:
    p: Problem = {"severity": severity, "code": code, "message": message}
    if objectId is not None:
        p["objectId"] = objectId
    if file is not None:
        p["file"] = file
    return p


def has_errors(problems: Iterable[Problem]) -> bool:
    return any(p["severity"] == "error" for p in problems)


def count_by_severity(problems: Iterable[Problem]) -> dict:
    errors = warnings = 0
    for p in problems:
        if p["severity"] == "error":
            errors += 1
        else:
            warnings += 1
    return {"errors": errors, "warnings": warnings}
