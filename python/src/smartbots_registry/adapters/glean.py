"""Glean adapter (adapter-glean): governed glossary + Glean indexing documents."""
from __future__ import annotations

import json
from typing import Any, Dict, List, Optional

from .._compat import locale_key
from ..adapter import Artifact, GenerateContext
from ..schema import ContextObject
from ._common import by_id, group_by_domain


def values_line(o: ContextObject) -> Optional[str]:
    if not o.values:
        return None
    return "Allowed values: " + ", ".join(f"{v.value} (aka {', '.join(v.aliases)})" if v.aliases else v.value for v in o.values)


def _relationships_of(id_: str, rels: List[ContextObject]) -> List[str]:
    return [f"{r.label} → {r.relation.object} ({r.relation.cardinality})" for r in rels if r.relation and r.relation.subject == id_]


def render_glossary(domain: str, org: str, objects: List[ContextObject]) -> str:
    rels = [o for o in objects if o.type == "relationship" and o.relation]
    lines: List[str] = [f"# {org} — {domain} glossary", "", "> Governed definitions from the semantic registry. Do not edit by hand.", ""]
    for o in by_id(objects):
        lines.append(f"## {o.label}")
        lines.append(f"_{o.type}{f' · {o.kind}' if o.kind else ''} · owner: {o.owner or 'unassigned'} · {o.status}_")
        lines.append("")
        lines.append(o.definition)
        vl = values_line(o)
        if vl:
            lines += ["", vl]
        if o.synonyms:
            lines += ["", f"Also known as: {', '.join(o.synonyms)}"]
        if o.counter_examples:
            lines += ["", "Not:"]
            lines += [f"- {c}" for c in o.counter_examples]
        rl = _relationships_of(o.id, rels)
        if rl:
            lines += ["", f"Relationships: {'; '.join(rl)}"]
        lines.append("")
    return "\n".join(lines)


def _body_text(o: ContextObject, rels: List[ContextObject]) -> str:
    parts = [o.definition]
    vl = values_line(o)
    if vl:
        parts.append(vl + ".")
    if o.synonyms:
        parts.append(f"Also known as: {', '.join(o.synonyms)}.")
    if o.counter_examples:
        parts.append(f"Excludes: {'; '.join(o.counter_examples)}.")
    rl = _relationships_of(o.id, rels)
    if rl:
        parts.append(f"Relationships: {'; '.join(rl)}.")
    return " ".join(parts)


def glean_documents(domain: str, objects: List[ContextObject]) -> Dict[str, Any]:
    rels = [o for o in objects if o.type == "relationship" and o.relation]
    documents = []
    for o in by_id(objects):
        props = [{"name": "type", "value": o.type}]
        if o.kind:
            props.append({"name": "kind", "value": o.kind})
        props += [
            {"name": "owner", "value": o.owner or "unassigned"},
            {"name": "domain", "value": o.domain},
            {"name": "status", "value": o.status},
        ]
        if o.synonyms:
            props.append({"name": "synonyms", "value": ", ".join(o.synonyms)})
        documents.append({
            "id": o.id,
            "title": o.label,
            "objectType": o.type,
            "body": {"mimeType": "text/plain", "textContent": _body_text(o, rels)},
            "permissions": {"allowAnonymousAccess": True},
            "customProperties": props,
        })
    return {"datasource": f"semantic_registry_{domain}", "documents": documents}


class GleanAdapter:
    name = "glean"

    def generate(self, objects: List[ContextObject], ctx: GenerateContext) -> List[Artifact]:
        artifacts: List[Artifact] = []
        for domain, objs in group_by_domain(objects).items():
            artifacts.append(Artifact(f"{domain}.glossary.md", render_glossary(domain, ctx.config.org, objs)))
            artifacts.append(Artifact(f"{domain}.glean.json", json.dumps(glean_documents(domain, objs), indent=2, ensure_ascii=False) + "\n"))
        return sorted(artifacts, key=lambda a: locale_key(a.path))


glean_adapter = GleanAdapter()
gleanAdapter = glean_adapter
