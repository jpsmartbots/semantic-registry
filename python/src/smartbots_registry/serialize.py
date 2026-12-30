from __future__ import annotations

from typing import Any, Dict

from .schema import ContextObject, to_plain
from .yamlio import stringify_yaml


def stringify_object(obj: ContextObject) -> str:
    """Canonical YAML with the stable, human-friendly field order of serialize.ts."""
    ordered: Dict[str, Any] = {
        "id": obj.id,
        "type": obj.type,
        "label": obj.label,
        "definition": obj.definition,
        "domain": obj.domain,
        "owner": obj.owner,
        "version": obj.version,
        "effective_date": obj.effective_date,
        "status": obj.status,
    }
    if obj.kind:
        ordered["kind"] = obj.kind
    ordered["synonyms"] = list(obj.synonyms)
    ordered["counter_examples"] = list(obj.counter_examples)
    if obj.values:
        ordered["values"] = to_plain(obj.values)
    ordered["entities"] = list(obj.entities)
    ordered["references"] = list(obj.references)
    ordered["target_platforms"] = list(obj.target_platforms)
    ordered["source_mappings"] = to_plain(obj.source_mappings)
    if obj.relation is not None:
        ordered["relation"] = to_plain(obj.relation)
    if obj.binding is not None:
        ordered["binding"] = to_plain(obj.binding)
    if obj.provenance:
        ordered["provenance"] = to_plain(obj.provenance)
    if obj.published is not None:
        ordered["published"] = dict(obj.published)
    return stringify_yaml(ordered)
