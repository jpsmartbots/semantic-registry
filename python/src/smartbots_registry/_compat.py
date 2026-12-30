"""Small helpers that reproduce JavaScript/Node semantics the TypeScript spec
relies on (ICU `localeCompare`, `Math.round`, `JSON.stringify`, `Date` ISO
strings), so Python answers are byte-comparable with the reference engine."""
from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from typing import Any, Iterable, Sequence

# ---------- ICU-like collation for String.prototype.localeCompare ----------

# CLDR root collation: punctuation/symbols < digits < letters. Within the
# punctuation block this is the DUCET order for the characters ids/paths use.
_PUNCT_ORDER = "_-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$"


def _primary(ch: str) -> tuple[int, int]:
    if ch.isdigit():
        return (1, ord(ch))
    if ch.isalpha():
        return (2, ord(ch.lower()))
    idx = _PUNCT_ORDER.find(ch)
    if idx >= 0:
        return (0, idx)
    if ch.isspace():
        return (0, -1)
    return (3, ord(ch))


def locale_key(s: str) -> tuple:
    """Sort key approximating `a.localeCompare(b)` under Node's ICU root locale."""
    primary = tuple(_primary(c) for c in s)
    # tertiary: lowercase before uppercase (ICU default), only breaks full ties
    tertiary = tuple(1 if c.isupper() else 0 for c in s)
    return (primary, tertiary)


def locale_sorted(items: Iterable[str]) -> list[str]:
    return sorted(items, key=locale_key)


def locale_compare(a: str, b: str) -> int:
    ka, kb = locale_key(a), locale_key(b)
    return -1 if ka < kb else (1 if ka > kb else 0)


# ---------- numbers ----------

def js_round(x: float) -> int:
    """Math.round: halves round toward +infinity."""
    return int(math.floor(x + 0.5))


def to_number(v: Any) -> float:
    """Loose JS `Number(v)` coercion (NaN for anything non-numeric)."""
    if isinstance(v, bool):
        return 1.0 if v else 0.0
    if isinstance(v, (int, float)):
        return float(v)
    if v is None:
        return math.nan
    if isinstance(v, str):
        s = v.strip()
        if s == "":
            return 0.0
        try:
            return float(s)
        except ValueError:
            return math.nan
    return math.nan


def js_min(*xs: float) -> float:
    return math.nan if any(math.isnan(x) for x in xs) else min(xs)


def js_max(*xs: float) -> float:
    return math.nan if any(math.isnan(x) for x in xs) else max(xs)


def falsy(v: Any) -> bool:
    """JS falsiness: undefined/null, "", 0, NaN, false. ([] and {} are truthy.)"""
    if v is None or v is False:
        return True
    if isinstance(v, str):
        return v == ""
    if isinstance(v, bool):
        return not v
    if isinstance(v, (int, float)):
        return v == 0 or (isinstance(v, float) and math.isnan(v))
    return False


def js_string(v: Any) -> str:
    """`String(v)` for JSON-ish values."""
    if isinstance(v, str):
        return v
    if v is None:
        return "null"
    if v is True:
        return "true"
    if v is False:
        return "false"
    if isinstance(v, float):
        return str(int(v)) if v.is_integer() and not math.isinf(v) else repr(v)
    if isinstance(v, int):
        return str(v)
    if isinstance(v, list):
        return ",".join(js_string(x) for x in v)
    if isinstance(v, dict):
        return "[object Object]"
    return str(v)


def js_includes(container: Any, item: Any) -> bool:
    """`container.includes(item)` for an array *or* a string (substring)."""
    if isinstance(container, str):
        return isinstance(item, str) and item in container
    if isinstance(container, (list, tuple)):
        return item in container
    return False


def js_length(v: Any) -> int:
    if isinstance(v, (str, list, tuple, dict)):
        return len(v)
    return 0


# ---------- JSON ----------

def _js_numbers(value: Any) -> Any:
    """JSON.stringify renders integral doubles without a fraction (1.0 -> 1)."""
    if isinstance(value, float):
        if math.isnan(value) or math.isinf(value):
            return None
        return int(value) if value.is_integer() else value
    if isinstance(value, dict):
        return {k: _js_numbers(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_js_numbers(v) for v in value]
    return value


def json_stringify(value: Any, indent: int | None = None, sort_keys: bool = False) -> str:
    """`JSON.stringify(value[, null, indent])` — compact separators, raw unicode."""
    value = _js_numbers(value)
    if indent is None:
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=sort_keys)
    return json.dumps(value, ensure_ascii=False, indent=indent, sort_keys=sort_keys)


# ---------- dates ----------

def iso_now() -> str:
    """`new Date().toISOString()` — UTC, millisecond precision, trailing Z."""
    now = datetime.now(timezone.utc)
    return now.strftime("%Y-%m-%dT%H:%M:%S.") + f"{now.microsecond // 1000:03d}Z"


def today() -> str:
    """`new Date().toISOString().slice(0, 10)` — the UTC calendar date."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def title_case(slug: str) -> str:
    return " ".join(w[:1].upper() + w[1:] for w in slug.split("_"))


def title_case_nonempty(slug: str) -> str:
    return " ".join(w[:1].upper() + w[1:] for w in slug.split("_") if w)


def strip_undefined(d: dict, keys: Sequence[str] | None = None) -> dict:
    """Drop keys whose value is None (JSON.stringify drops `undefined` members).
    With `keys`, only those keys are considered."""
    if keys is None:
        return {k: v for k, v in d.items() if v is not None}
    return {k: v for k, v in d.items() if not (k in keys and v is None)}
