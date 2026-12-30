from __future__ import annotations

import hashlib
from typing import Any

from ._compat import json_stringify
from .schema import ContextObject, to_plain

_EXCLUDED = ("version", "status", "owner", "effective_date", "provenance", "published")


def stable_stringify(value: Any) -> str:
    """Deterministic JSON with recursively sorted keys (hash.ts `stableStringify`)."""
    return json_stringify(value, sort_keys=True)


def hash_object(obj: ContextObject) -> str:
    """Content hash of an object's *meaning* — first 16 hex chars of sha256 over the
    stable JSON of everything except lifecycle/governance metadata."""
    meaning = {k: v for k, v in to_plain(obj).items() if k not in _EXCLUDED}
    return hashlib.sha256(stable_stringify(meaning).encode("utf-8")).hexdigest()[:16]
