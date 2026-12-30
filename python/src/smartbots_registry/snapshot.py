"""The in-memory, immutable index the server answers from (snapshot.ts)."""
from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Set, Tuple

from ._compat import iso_now, locale_key
from .graph import build_dependency_graph
from .hash import hash_object
from .load import load_registry
from .schema import ContextObject

_NON_ALNUM = re.compile(r"[^a-z0-9]+")
_WS = re.compile(r"\s+")


@dataclass
class RelEdge:
    id: str
    label: str
    subject: str
    object: str
    cardinality: str
    directed: bool
    kind: Optional[str] = None

    def to_dict(self) -> dict:
        d = {
            "id": self.id,
            "label": self.label,
            "subject": self.subject,
            "object": self.object,
            "cardinality": self.cardinality,
            "directed": self.directed,
        }
        if self.kind is not None:
            d["kind"] = self.kind
        return d


@dataclass
class ServeSnapshot:
    root: str
    org: str
    domains: List[str]
    loaded_at: str
    fingerprint: str
    objects: List[ContextObject]
    by_id: Dict[str, ContextObject]
    lexicon: Dict[str, List[str]]
    value_index: Dict[str, Dict[str, Tuple[str, str]]]
    forward: Dict[str, Set[str]]
    reverse: Dict[str, Set[str]]
    rel_edges: List[RelEdge] = field(default_factory=list)
    ref_count: Dict[str, int] = field(default_factory=dict)

    # camelCase aliases matching the TS field names
    @property
    def loadedAt(self) -> str:  # noqa: N802
        return self.loaded_at

    @property
    def byId(self) -> Dict[str, ContextObject]:  # noqa: N802
        return self.by_id


def normalize(s: str) -> str:
    """Case/space/punctuation-insensitive form of a name or value."""
    return _WS.sub(" ", _NON_ALNUM.sub(" ", s.lower()).strip())


def _add_lex(lexicon: Dict[str, List[str]], key: str, id_: str) -> None:
    k = normalize(key)
    if not k:
        return
    ids = lexicon.setdefault(k, [])
    if id_ not in ids:
        ids.append(id_)


def build_snapshot(root: str) -> ServeSnapshot:
    """Build the serve index from the registry at `root`."""
    loaded = load_registry(root)
    objects = loaded.objects
    by_id = {o.id: o for o in objects}

    lexicon: Dict[str, List[str]] = {}
    value_index: Dict[str, Dict[str, Tuple[str, str]]] = {}
    for o in objects:
        _add_lex(lexicon, o.id, o.id)
        slug = ".".join(o.id.split(".")[1:])
        _add_lex(lexicon, slug, o.id)
        _add_lex(lexicon, o.label, o.id)
        for s in o.synonyms:
            _add_lex(lexicon, s, o.id)
        if o.values:
            vmap: Dict[str, Tuple[str, str]] = {}
            for v in o.values:
                vmap[normalize(v.value)] = (v.value, "value")
                if v.label:
                    vmap[normalize(v.label)] = (v.value, "label")
                for a in v.aliases or []:
                    vmap[normalize(a)] = (v.value, "alias")
            value_index[o.id] = vmap

    graph = build_dependency_graph(objects)
    ref_count = {id_: len(deps) for id_, deps in graph.reverse.items()}

    rel_edges = [
        RelEdge(
            id=o.id,
            label=o.label,
            subject=o.relation.subject,
            object=o.relation.object,
            cardinality=o.relation.cardinality,
            directed=o.relation.directed if o.relation.directed is not None else True,
            kind=o.kind,
        )
        for o in objects
        if o.type == "relationship" and o.relation
    ]

    fp = hashlib.sha256()
    for o in sorted(objects, key=lambda x: locale_key(x.id)):
        fp.update(f"{o.id}@{o.version}:{hash_object(o)}\n".encode("utf-8"))

    return ServeSnapshot(
        root=root,
        org=loaded.config.org,
        domains=list(loaded.config.domains),
        loaded_at=iso_now(),
        fingerprint=f"sha256:{fp.hexdigest()[:16]}",
        objects=objects,
        by_id=by_id,
        lexicon=lexicon,
        value_index=value_index,
        forward=graph.forward,
        reverse=graph.reverse,
        rel_edges=rel_edges,
        ref_count=ref_count,
    )


buildSnapshot = build_snapshot
