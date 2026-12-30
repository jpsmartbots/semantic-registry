"""Claude adapter (adapter-claude): context blocks + MCP tool specs per domain."""
from __future__ import annotations

import json
from typing import Any, Dict, List

from .._compat import locale_key
from ..adapter import Artifact, GenerateContext
from ..schema import KG_LAYERS, ContextObject
from ._common import by_id, first_sentence, group_by_domain, values_text


def _bullet_list(heading: str, items: List[str]) -> str:
    if not items:
        return ""
    return f"\n**{heading}:**\n" + "\n".join(f"- {i}" for i in items) + "\n"


def _render_object(o: ContextObject) -> str:
    header = f"### {o.label}  `{o.id}`\n\n_v{o.version} · owner: {o.owner} · status: {o.status}_\n\n{o.definition}\n"
    return (
        header
        + _bullet_list("Included / excluded", o.counter_examples)
        + _bullet_list("Allowed values", values_text(o))
        + _bullet_list("Also known as", o.synonyms)
        + _bullet_list("Examples", o.examples)
    )


def _layer_sort_key(order: List[str]):  # noqa: ANN202
    def key(k: str):  # noqa: ANN202
        idx = order.index(k) if k in order else len(order)
        return (idx, locale_key(k))

    return key


def _render_ontology(objects: List[ContextObject]) -> str:
    entities = by_id([o for o in objects if o.type == "entity"])
    rels = [o for o in objects if o.type == "relationship" and o.relation]
    if not entities and not rels:
        return ""
    lines = ["## Ontology (entities & relationships)", "", "### Entities"]
    for e in entities:
        out = [f"{r.label} → `{r.relation.object}` ({r.relation.cardinality})" for r in rels if r.relation.subject == e.id]
        lines.append(f"- `{e.id}` — {e.label}" + (f"; relationships: {', '.join(out)}" if out else ""))
    if rels:
        lines += ["", "### Relationships (by KG layer)"]
        order = [*KG_LAYERS, "__other__"]
        groups: Dict[str, List[ContextObject]] = {}
        for r in rels:
            groups.setdefault(r.kind or "__other__", []).append(r)
        for key in sorted(groups, key=_layer_sort_key(order)):
            title = "unclassified" if key == "__other__" else key
            lines += ["", f"**{title}**"]
            for r in by_id(groups[key]):
                rel = r.relation
                lines.append(f"- {r.label}: `{rel.subject}` → `{rel.object}` ({rel.cardinality}) — {first_sentence(r.definition)}")
    return "\n".join(lines) + "\n"


def render_context_block(domain: str, org: str, objects: List[ContextObject]) -> str:
    intro = f"# {org} — {domain} context\n\n> Generated from the semantic registry. Do not edit by hand; edit the registry and re-publish.\n\n"
    ontology = _render_ontology(objects)
    return intro + (ontology + "\n---\n\n" if ontology else "") + "\n---\n\n".join(_render_object(o) for o in by_id(objects)) + "\n"


def render_mcp_spec(domain: str, objects: List[ContextObject]) -> str:
    ids = sorted(o.id for o in objects)
    tools: List[Dict[str, Any]] = [
        {
            "name": f"{domain}_context_lookup",
            "description": f"Look up governed {domain} semantic definitions from the registry.",
            "inputSchema": {
                "type": "object",
                "properties": {"object_id": {"type": "string", "description": "The context object id to resolve.", "enum": ids}},
                "required": ["object_id"],
            },
        }
    ]
    entity_ids = sorted(o.id for o in objects if o.type == "entity")
    if entity_ids:
        tools.append({
            "name": f"{domain}_ontology_query",
            "description": f"Return a {domain} entity's governed definition plus its relationships (subject/object/cardinality) from the ontology — for graph reasoning over how entities connect.",
            "inputSchema": {
                "type": "object",
                "properties": {"entity_id": {"type": "string", "description": "The entity id to describe.", "enum": entity_ids}},
                "required": ["entity_id"],
            },
        })
    return json.dumps({"tools": tools}, indent=2, ensure_ascii=False) + "\n"


class ClaudeAdapter:
    name = "claude"

    def generate(self, objects: List[ContextObject], ctx: GenerateContext) -> List[Artifact]:
        artifacts: List[Artifact] = []
        for domain, objs in group_by_domain(objects).items():
            artifacts.append(Artifact(f"{domain}.context.md", render_context_block(domain, ctx.config.org, objs)))
            artifacts.append(Artifact(f"{domain}.mcp.json", render_mcp_spec(domain, objs)))
        return sorted(artifacts, key=lambda a: locale_key(a.path))


claude_adapter = ClaudeAdapter()
claudeAdapter = claude_adapter
