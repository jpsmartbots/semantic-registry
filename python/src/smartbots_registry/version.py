from __future__ import annotations

from typing import Literal, Optional, TypedDict

from .schema import SEMVER_RE


class Semver(TypedDict):
    major: int
    minor: int
    patch: int


def parse_semver(v: str) -> Optional[Semver]:
    m = SEMVER_RE.match(v)
    if not m:
        return None
    return {"major": int(m.group(1)), "minor": int(m.group(2)), "patch": int(m.group(3))}


def compare_semver(a: str, b: str) -> int:
    """-1 if a<b, 0 if equal, 1 if a>b. Invalid versions sort last."""
    pa = parse_semver(a)
    pb = parse_semver(b)
    if not pa or not pb:
        return -1 if pa else (1 if pb else 0)
    d = (pa["major"] - pb["major"]) or (pa["minor"] - pb["minor"]) or (pa["patch"] - pb["patch"])
    return -1 if d < 0 else (1 if d > 0 else 0)


ChangeLevel = Literal["new", "patch", "minor", "major", "removed", "none"]


def classify_version_change(old_v: Optional[str], new_v: Optional[str]) -> ChangeLevel:
    if old_v is None and new_v is not None:
        return "new"
    if old_v is not None and new_v is None:
        return "removed"
    if old_v is None or new_v is None:
        return "none"
    a = parse_semver(old_v)
    b = parse_semver(new_v)
    if not a or not b:
        return "none"
    if b["major"] != a["major"]:
        return "major"
    if b["minor"] != a["minor"]:
        return "minor"
    if b["patch"] != a["patch"]:
        return "patch"
    return "none"


def is_breaking(level: ChangeLevel) -> bool:
    return level in ("major", "removed")
