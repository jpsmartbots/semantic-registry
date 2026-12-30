from __future__ import annotations

import os
import re
from typing import Dict, Optional

from .schema import ID_PREFIX_BY_TYPE, OBJECT_TYPES

FOLDER_BY_TYPE: Dict[str, str] = {
    "business_term": "terms",
    "metric": "metrics",
    "metric_view": "metric_views",
    "entity": "entities",
    "relationship": "relationships",
    "business_rule": "rules",
    "source_mapping": "sources",
    "agent_contract": "agents",
    "feedback_signal": "feedback",
}

_TYPE_BY_ALIAS: Dict[str, str] = {}
for _t in OBJECT_TYPES:
    _TYPE_BY_ALIAS[_t] = _t
    _TYPE_BY_ALIAS[ID_PREFIX_BY_TYPE[_t]] = _t


def resolve_type(value: str) -> Optional[str]:
    """Resolve a type name or id prefix to a canonical object type, or None."""
    return _TYPE_BY_ALIAS.get(value)


def slug_from_name(name: str) -> str:
    """Reduce an arbitrary name (possibly `prefix.name`) to a bare snake_case slug."""
    return re.sub(r"^.*\.", "", name)


def id_for(type_: str, slug: str) -> str:
    return f"{ID_PREFIX_BY_TYPE[type_]}.{slug}"


def object_rel_path(domain: str, type_: str, slug: str) -> str:
    """Path (relative to the registry root) where an object's YAML lives."""
    return os.path.join("domains", domain, FOLDER_BY_TYPE[type_], f"{slug}.yaml")
