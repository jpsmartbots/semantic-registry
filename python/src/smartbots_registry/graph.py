from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, Iterable, List, Optional, Set

from .schema import ContextObject


@dataclass
class DependencyGraph:
    forward: Dict[str, Set[str]]
    reverse: Dict[str, Set[str]]


def _resolve_ref(token: str, index: Dict[str, ContextObject]) -> Optional[str]:
    if token in index:
        return token
    as_entity = f"entity.{token}"
    if as_entity in index:
        return as_entity
    return None


def build_dependency_graph(objects: List[ContextObject]) -> DependencyGraph:
    index = {o.id: o for o in objects}
    forward: Dict[str, Set[str]] = {o.id: set() for o in objects}
    reverse: Dict[str, Set[str]] = {o.id: set() for o in objects}
    # insertion-ordered sets: use dicts to keep JS Set iteration order
    fwd_order: Dict[str, Dict[str, None]] = {o.id: {} for o in objects}
    rev_order: Dict[str, Dict[str, None]] = {o.id: {} for o in objects}
    for o in objects:
        view_ref = o.binding.databricks.view if (o.binding and o.binding.databricks) else None
        rel_refs = [o.relation.subject, o.relation.object] if o.relation else []
        tokens = [*o.references, *o.entities, *([view_ref] if view_ref else []), *rel_refs]
        for token in tokens:
            target = _resolve_ref(token, index)
            if not target or target == o.id:
                continue
            fwd_order[o.id][target] = None
            rev_order[target][o.id] = None
    for k, d in fwd_order.items():
        forward[k] = _OrderedSet(d)
    for k, d in rev_order.items():
        reverse[k] = _OrderedSet(d)
    return DependencyGraph(forward=forward, reverse=reverse)


class _OrderedSet(set):
    """A set that also remembers insertion order when iterated (JS `Set`)."""

    def __init__(self, keys: Dict[str, None]):
        super().__init__(keys)
        self._order = list(keys)

    def __iter__(self):
        return iter(self._order)

    def add(self, item):  # noqa: ANN001
        if item not in self:
            super().add(item)
            self._order.append(item)


def affected_by(graph: DependencyGraph, changed_ids: Iterable[str]) -> Set[str]:
    """Everything that transitively references `changed_ids` (not including them)."""
    changed = list(changed_ids)
    seen: Set[str] = set()
    stack = list(changed)
    while stack:
        cur = stack.pop()
        for dependent in graph.reverse.get(cur, ()):
            if dependent not in seen:
                seen.add(dependent)
                stack.append(dependent)
    for cid in changed:
        seen.discard(cid)
    return seen
