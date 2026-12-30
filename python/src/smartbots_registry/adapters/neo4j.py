"""Neo4j adapter (adapter-neo4j): graph schema (Cypher), import, HTTP client."""
from __future__ import annotations

import base64
import json
import re
from typing import Any, Dict, List, Optional, Union

import httpx

from .._compat import today
from ..adapter import Artifact, GenerateContext
from ..schema import ContextObject, parse_context_object
from ._common import by_id


def _slug(id_: str) -> str:
    parts = id_.split(".")
    return parts[1] if len(parts) > 1 else id_


def label_for(entity_id: str) -> str:
    """`entity.org_hierarchy` → `OrgHierarchy`"""
    return "".join(w[:1].upper() + w[1:] for w in _slug(entity_id).split("_") if w)


def rel_type_for(rel_id: str) -> str:
    """`rel.reports_to` → `REPORTS_TO`"""
    return _slug(rel_id).upper()


def cypher_schema(entities: List[ContextObject], relationships: List[ContextObject]) -> Dict[str, Any]:
    labels = {e.id: label_for(e.id) for e in entities}
    statements = [
        f"CREATE CONSTRAINT constraint_{labels[e.id].lower()}_id IF NOT EXISTS FOR (n:{labels[e.id]}) REQUIRE n.id IS UNIQUE;"
        for e in by_id(entities)
    ]
    rel_lines = []
    for r in by_id([r for r in relationships if r.relation]):
        s = labels.get(r.relation.subject) or label_for(r.relation.subject)
        o = labels.get(r.relation.object) or label_for(r.relation.object)
        rel_lines.append(f"// (:{s})-[:{rel_type_for(r.id)}]->(:{o})   {r.relation.cardinality}")
    script = "\n".join([
        "// Generated from the semantic registry — do not edit by hand.",
        "// Node uniqueness constraints (ontology schema). Relationship types below.",
        "",
        *statements,
        "",
        "// Relationship types (canonical patterns; Neo4j has no DDL for these):",
        *(rel_lines or ["// (none)"]),
        "",
    ])
    return {"statements": statements, "script": script}


def objects_from_neo4j_schema(domain: str, node_labels: List[str], rels: List[Dict[str, str]], from_: str) -> List[ContextObject]:
    """Draft entity + relationship objects from a Neo4j schema (labels + rel patterns)."""
    d = today()
    provenance = [{"source": f"neo4j:{from_}"}]

    def id_for_label(label: str) -> str:
        return "entity." + re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", label).lower()

    entities = [
        parse_context_object({
            "id": id_for_label(label),
            "type": "entity",
            "label": label,
            "definition": f"Imported from Neo4j label '{label}'. TODO: confirm the business definition.",
            "domain": domain,
            "owner": "",
            "version": "0.1.0",
            "effective_date": d,
            "status": "draft",
            "provenance": provenance,
        })
        for label in node_labels
    ]
    relationships = [
        parse_context_object({
            "id": f"rel.{r['type'].lower()}",
            "type": "relationship",
            "label": " ".join(w[:1].upper() + w[1:] for w in r["type"].lower().split("_")),
            "definition": f"Imported from Neo4j relationship type '{r['type']}'. TODO: confirm the business definition.",
            "domain": domain,
            "owner": "",
            "version": "0.1.0",
            "effective_date": d,
            "status": "draft",
            "relation": {"subject": id_for_label(r["from"]), "object": id_for_label(r["to"]), "cardinality": "many_to_many", "directed": True},
            "provenance": provenance,
        })
        for r in rels
    ]
    return [*entities, *relationships]


def _normalize_host(host: str) -> str:
    h = host.rstrip("/")
    return h if re.match(r"^https?://", h) else f"https://{h}"


class Neo4jClient:
    """Minimal client over the HTTP transactional Cypher endpoint (`POST /db/<db>/tx/commit`)."""

    def __init__(self, host: str, user: str, password: str, database: Optional[str] = None, http: Optional[httpx.Client] = None):
        self.base = _normalize_host(host)
        self.database = database or "neo4j"
        self.auth = "Basic " + base64.b64encode(f"{user}:{password}".encode("utf-8")).decode("ascii")
        self._http = http or httpx.Client(timeout=60)

    def run(self, statements: Union[str, List[str]]) -> List[Dict[str, Any]]:
        lst = [s for s in ([statements] if isinstance(statements, str) else statements) if s.strip()]
        res = self._http.post(
            f"{self.base}/db/{self.database}/tx/commit",
            headers={"authorization": self.auth, "content-type": "application/json", "accept": "application/json"},
            content=json.dumps({"statements": [{"statement": s} for s in lst]}),
        )
        if res.status_code >= 400:
            raise RuntimeError(f"Neo4j HTTP {res.status_code}: {res.text[:300]}")
        body = res.json()
        if body.get("errors"):
            raise RuntimeError("Neo4j error: " + "; ".join(str(e.get("message") or e.get("code")) for e in body["errors"]))
        return [{"columns": r.get("columns") or [], "rows": [d.get("row") or [] for d in (r.get("data") or [])]} for r in (body.get("results") or [])]

    def ping(self) -> bool:
        r = self.run("RETURN 1")
        return bool(r) and len(r[0]["rows"]) == 1


class Neo4jAdapter:
    name = "neo4j"

    def generate(self, objects: List[ContextObject], ctx: GenerateContext) -> List[Artifact]:  # noqa: ARG002
        entities = [o for o in objects if o.type == "entity"]
        relationships = [o for o in objects if o.type == "relationship"]
        if not entities:
            return []
        return [Artifact("schema.cypher", cypher_schema(entities, relationships)["script"])]


neo4j_adapter = Neo4jAdapter()
neo4jAdapter = neo4j_adapter
labelFor = label_for
relTypeFor = rel_type_for
cypherSchema = cypher_schema
objectsFromNeo4jSchema = objects_from_neo4j_schema
