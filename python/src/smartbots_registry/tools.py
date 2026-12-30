"""The deterministic semantic tools (tools.ts): pure lookups against a snapshot."""
from __future__ import annotations

import json
import math
import os
from typing import Any, Dict, List, Optional

from ._compat import iso_now, js_includes, js_length, js_max, js_min, js_round, locale_key, strip_undefined, to_number
from .schema import ContextObject, to_plain
from .snapshot import ServeSnapshot, normalize

TOOL_NAMES = ["bootstrap", "define", "resolve_value", "neighborhood", "metric", "search", "manifest"]


def resolve_scope(snap: ServeSnapshot, opts: Dict[str, Any]) -> Any:
    """Explicit `domains` wins (verbatim, strict); else an agent_contract's domain +
    the domains of what it references; else every domain present in the snapshot."""
    domains = opts.get("domains")
    if domains is not None and js_length(domains):
        return domains
    agent_id = opts.get("agent_id")
    if agent_id:
        contract = snap.by_id.get(agent_id) if isinstance(agent_id, str) else None
        if contract is None and isinstance(agent_id, str):
            contract = snap.by_id.get(f"agent.{agent_id}")
        if contract and contract.type == "agent_contract":
            ds: Dict[str, None] = {contract.domain: None}
            for ref in snap.forward.get(contract.id, ()):
                o = snap.by_id.get(ref)
                if o:
                    ds[o.domain] = None
            return list(ds)
    return sorted({o.domain for o in snap.objects})


def _in_scope(o: ContextObject, scope: Any) -> bool:
    return js_includes(scope, o.domain)


def envelope(snap: ServeSnapshot, scope: Any, result: Any) -> Dict[str, Any]:
    return {
        "registry_version": snap.fingerprint,
        "org": snap.org,
        "served_at": iso_now(),
        "scope": scope,
        "result": result,
    }


def log_feedback(snap: ServeSnapshot, entry: Dict[str, Any]) -> None:
    """Append a retrieval miss to .smartbots/serve-feedback.jsonl (never raises)."""
    try:
        file = os.path.join(snap.root, ".smartbots", "serve-feedback.jsonl")
        os.makedirs(os.path.dirname(file), exist_ok=True)
        with open(file, "a", encoding="utf-8") as fh:
            fh.write(json.dumps({"ts": iso_now(), **entry}, ensure_ascii=False, separators=(",", ":")) + "\n")
    except Exception:  # noqa: BLE001
        pass


# ---------- resolution (the lexicon ladder) ----------


FUZZY_COVERAGE = 0.8


def resolve_name(snap: ServeSnapshot, name: str, types: Optional[List[str]] = None) -> Dict[str, Any]:
    """id -> exact lexicon -> fuzzy. Never guesses on ties.

    Fuzzy accepts a query that is part of a known name ("org_hier" -> "org hierarchy"),
    or a known name that makes up nearly all of the query (a plural, "active employees").
    It does NOT accept a longer phrase merely because it contains a known name:
    "indirect member" is a different concept from "member", and answering with
    "member" would be a guess. Those fall through to a miss with suggestions.
    """

    def type_ok(id_: str) -> bool:
        if types is None:
            return True
        o = snap.by_id.get(id_)
        return js_includes(types, o.type if o else "")

    if name in snap.by_id and type_ok(name):
        return {"ids": [name], "via": "id"}
    exact = [i for i in snap.lexicon.get(normalize(name), []) if type_ok(i)]
    if exact:
        return {"ids": exact, "via": "lexicon"}
    q = normalize(name)
    if not q:
        return {"ids": [], "via": "none"}
    fuzzy: List[str] = []
    for key, ids in snap.lexicon.items():
        if q in key or (key in q and len(key) >= len(q) * FUZZY_COVERAGE):
            for id_ in ids:
                if type_ok(id_) and id_ not in fuzzy:
                    fuzzy.append(id_)
    return {"ids": fuzzy, "via": "fuzzy"} if fuzzy else {"ids": [], "via": "none"}


# ---------- payload shapes ----------


def full_record(snap: ServeSnapshot, o: ContextObject) -> Dict[str, Any]:
    rec = {
        "id": o.id,
        "type": o.type,
        "label": o.label,
        "definition": o.definition,
        "domain": o.domain,
        "kind": o.kind,
        "status": o.status,
        "version": o.version,
        "owner": o.owner,
        "synonyms": list(o.synonyms),
        "counter_examples": list(o.counter_examples),
        "values": to_plain(o.values) if o.values is not None else None,
        "relation": to_plain(o.relation) if o.relation is not None else None,
        "binding": to_plain(o.binding) if o.binding is not None else None,
        "source_mappings": to_plain(o.source_mappings),
        "provenance": to_plain(o.provenance) if o.provenance is not None else None,
        "references": sorted(snap.forward.get(o.id, ())),
        "referenced_by": sorted(snap.reverse.get(o.id, ())),
    }
    return strip_undefined(rec, ["kind", "values", "relation", "binding", "provenance"])


def stub(o: ContextObject) -> Dict[str, Any]:
    return {"id": o.id, "type": o.type, "label": o.label, "synonyms": list(o.synonyms)}


def _node(o: ContextObject) -> Dict[str, Any]:
    return strip_undefined({"id": o.id, "label": o.label, "kind": o.kind, "domain": o.domain}, ["kind"])


# ---------- the tools ----------


def manifest(snap: ServeSnapshot) -> Dict[str, Any]:
    counts: Dict[str, int] = {}
    for o in snap.objects:
        counts[o.type] = counts.get(o.type, 0) + 1
    return {
        "org": snap.org,
        "domains": snap.domains,
        "registry_version": snap.fingerprint,
        "loaded_at": snap.loaded_at,
        "counts_by_type": counts,
        "tools": list(TOOL_NAMES),
    }


def _status_weight(o: ContextObject) -> float:
    return 2 if o.status == "approved" else (1 if o.status == "draft" else 0.5)


def _js_slice_end(lst: list, k: Any) -> list:
    """`lst.slice(0, k)` with JS coercion of `k`."""
    n = to_number(k)
    if math.isnan(n):
        return []
    if math.isinf(n):
        return list(lst) if n > 0 else []
    return lst[: int(n)]  # negative counts from the end, as in JS


def bootstrap(snap: ServeSnapshot, opts: Dict[str, Any]) -> Dict[str, Any]:
    scope = resolve_scope(snap, opts)
    scoped = [o for o in snap.objects if _in_scope(o, scope)]
    ids = {o.id for o in scoped}
    nodes = [_node(o) for o in scoped if o.type == "entity"]
    edges = [e.to_dict() for e in snap.rel_edges if e.id in ids]

    k = opts.get("hot_terms")
    k = 12 if k is None else k
    terms = [o for o in scoped if o.type == "business_term"]

    def weight(o: ContextObject) -> float:
        return snap.ref_count.get(o.id, 0) * _status_weight(o)

    terms.sort(key=lambda o: (-weight(o), locale_key(o.id)))
    hot = [full_record(snap, o) for o in _js_slice_end(terms, k)]
    return {
        "scope": scope,
        "ontology": {"nodes": nodes, "edges": edges},
        "hot_terms": hot,
        "index": [stub(o) for o in scoped],
        "guidance": "Call define/metric with an id from the index for full governed detail; resolve_value to canonicalize raw values; neighborhood to expand the graph around an entity.",
    }


def define(snap: ServeSnapshot, opts: Dict[str, Any]) -> Dict[str, Any]:
    scope = resolve_scope(snap, opts)
    term = opts["term"]
    res = resolve_name(snap, term)
    ids = [i for i in res["ids"] if _in_scope(snap.by_id[i], scope)]
    if len(ids) == 1:
        return {"found": True, "matched_via": res["via"], "object": full_record(snap, snap.by_id[ids[0]])}
    if len(ids) > 1:
        return {"found": False, "ambiguous": True, "candidates": [stub(snap.by_id[i]) for i in ids]}
    log_feedback(snap, {"tool": "define", "term": term, "miss": True})
    suggestions = search(snap, {**opts, "query": term, "limit": 5})["results"]
    return {"found": False, "ambiguous": False, "suggestions": suggestions}


def resolve_value(snap: ServeSnapshot, opts: Dict[str, Any]) -> Dict[str, Any]:
    scope = resolve_scope(snap, opts)
    field, value = opts["field"], opts["value"]
    field_res = resolve_name(snap, field)
    term_ids = [i for i in field_res["ids"] if i in snap.value_index and _in_scope(snap.by_id[i], scope)]
    if not term_ids:
        log_feedback(snap, {"tool": "resolve_value", "field": field, "value": value, "miss": "field"})
        return {"resolved": False, "reason": f"no value set found for field '{field}'"}
    q = normalize(value)
    for term_id in term_ids:
        hit = snap.value_index[term_id].get(q)
        if hit:
            return {"resolved": True, "canonical": hit[0], "matched_via": hit[1], "term_id": term_id}
    log_feedback(snap, {"tool": "resolve_value", "field": field, "value": value, "miss": "value"})
    candidates = [
        {"term_id": i, "value": v.value, "aliases": list(v.aliases)}
        for i in term_ids
        for v in (snap.by_id[i].values or [])
    ]
    return {"resolved": False, "reason": f"'{value}' not in the value set", "candidates": candidates}


def neighborhood(snap: ServeSnapshot, opts: Dict[str, Any]) -> Dict[str, Any]:
    scope = resolve_scope(snap, opts)
    entity = opts["entity"]
    res = resolve_name(snap, entity, ["entity"])
    centers = [i for i in res["ids"] if _in_scope(snap.by_id[i], scope)]
    if len(centers) != 1:
        if not centers:
            log_feedback(snap, {"tool": "neighborhood", "entity": entity, "miss": True})
            return {"found": False, "ambiguous": False}
        return {"found": False, "ambiguous": True, "candidates": [stub(snap.by_id[i]) for i in centers]}

    depth_in = opts.get("depth")
    depth = js_max(1.0, js_min(1.0 if depth_in is None else to_number(depth_in), 4.0))
    kinds = opts.get("kinds")
    if kinds is None or not js_length(kinds):
        edges = list(snap.rel_edges)
    else:
        edges = [e for e in snap.rel_edges if e.kind and js_includes(kinds, e.kind)]

    seen: Dict[str, None] = {c: None for c in centers}
    frontier = set(centers)
    used: set = set()
    d = 0
    while d < depth:  # NaN depth → no iterations, as in JS
        nxt: Dict[str, None] = {}
        for e in edges:
            if e.subject in frontier or e.object in frontier:
                used.add(e.id)
                for n in (e.subject, e.object):
                    if n not in seen:
                        nxt[n] = None
        for n in nxt:
            seen[n] = None
        frontier = set(nxt)
        if not nxt:
            break
        d += 1

    attached = [
        stub(snap.by_id[i])
        for i in snap.reverse.get(centers[0], ())
        if snap.by_id[i].type != "relationship"
    ]

    nodes = []
    for id_ in seen:
        o = snap.by_id.get(id_)
        nodes.append(_node(o) if o else {"id": id_, "label": id_})
    return {
        "found": True,
        "center": centers[0],
        "nodes": nodes,
        "edges": [e.to_dict() for e in snap.rel_edges if e.id in used],
        "attached": attached,
    }


def metric(snap: ServeSnapshot, opts: Dict[str, Any]) -> Dict[str, Any]:
    scope = resolve_scope(snap, opts)
    name = opts["metric"]
    res = resolve_name(snap, name, ["metric", "metric_view"])
    ids = [i for i in res["ids"] if _in_scope(snap.by_id[i], scope)]
    if len(ids) == 1:
        return {"found": True, "object": full_record(snap, snap.by_id[ids[0]])}
    if len(ids) > 1:
        return {"found": False, "ambiguous": True, "candidates": [stub(snap.by_id[i]) for i in ids]}
    log_feedback(snap, {"tool": "metric", "metric": name, "miss": True})
    return {"found": False, "ambiguous": False}


def search(snap: ServeSnapshot, opts: Dict[str, Any]) -> Dict[str, Any]:
    scope = resolve_scope(snap, opts)
    query = opts["query"]
    q = normalize(query)
    terms = [t for t in q.split(" ") if t]
    limit_in = opts.get("limit")
    limit = js_max(1.0, js_min(10.0 if limit_in is None else to_number(limit_in), 50.0))
    types = opts.get("types")

    scored: List[Dict[str, Any]] = []
    for o in snap.objects:
        if not _in_scope(o, scope):
            continue
        if types is not None and js_length(types) and not js_includes(types, o.type):
            continue
        label = normalize(o.label)
        syns = [normalize(s) for s in o.synonyms]
        definition = normalize(o.definition or "")
        score = 0.0
        if label == q:
            score += 100
        elif q in label:
            score += 60
        if any(s == q for s in syns):
            score += 80
        elif any(q in s for s in syns):
            score += 50
        if q in normalize(o.id):
            score += 40
        for t in terms:
            if t in label:
                score += 15
            if t in definition:
                score += 5
        if score <= 0:
            continue
        score *= 1 + min(snap.ref_count.get(o.id, 0), 5) * 0.1
        scored.append({
            "id": o.id,
            "type": o.type,
            "label": o.label,
            "score": js_round(score),
            "snippet": (o.definition or "")[:160],
        })
    scored.sort(key=lambda r: (-r["score"], locale_key(r["id"])))
    if not scored:
        log_feedback(snap, {"tool": "search", "query": query, "miss": True})
    return {"results": _js_slice_end(scored, limit), "total": len(scored)}


# camelCase aliases (TS names)
resolveScope = resolve_scope
resolveName = resolve_name
resolveValue = resolve_value
logFeedback = log_feedback
