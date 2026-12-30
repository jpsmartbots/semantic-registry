from __future__ import annotations

import re
from typing import Dict, List

from .._compat import locale_key
from ..schema import ContextObject

_SENTENCE = re.compile(r"^(.*?[.?!])(\s|$)")


def first_sentence(text: str) -> str:
    s = re.sub(r"\s+", " ", text).strip()
    m = _SENTENCE.match(s)
    return (m.group(1) if m else s)[:160]


def group_by_domain(objects: List[ContextObject]) -> Dict[str, List[ContextObject]]:
    out: Dict[str, List[ContextObject]] = {}
    for o in objects:
        out.setdefault(o.domain, []).append(o)
    return out


def by_id(objects: List[ContextObject]) -> List[ContextObject]:
    return sorted(objects, key=lambda o: locale_key(o.id))


def values_text(o: ContextObject) -> List[str]:
    return [f"{v.value} (aka {', '.join(v.aliases)})" if v.aliases else v.value for v in (o.values or [])]
