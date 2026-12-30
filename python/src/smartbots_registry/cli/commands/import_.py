from __future__ import annotations

import os
import re
from typing import Optional

from ...adapters.databricks import objects_from_metric_view, parse_metric_view_yaml
from ...adapters.neo4j import objects_from_neo4j_schema
from ...paths import object_rel_path, slug_from_name
from ...schema import ContextObject
from ...serialize import stringify_object
from ...yamlio import parse_yaml, stringify_yaml
from ..context import load_context
from ..errors import EXIT, CliError
from ..output import GlobalOpts, line, pc, print_json
from ..platforms import databricks_client, neo4j_client


def write_object(root: str, obj: ContextObject) -> str:
    rel = object_rel_path(obj.domain, obj.type, slug_from_name(obj.id))
    abs_path = os.path.join(root, rel)
    os.makedirs(os.path.dirname(abs_path), exist_ok=True)
    open(abs_path, "w", encoding="utf-8").write(stringify_object(obj))
    return rel


def ensure_domain_registered(root: str, domain: str) -> None:
    path = os.path.join(root, "registry.config.yaml")
    if not os.path.exists(path):
        return
    doc = parse_yaml(open(path, encoding="utf-8").read()) or {}
    domains = doc.get("domains") if isinstance(doc.get("domains"), list) else []
    if domain not in domains:
        doc["domains"] = sorted([*domains, domain])
        open(path, "w", encoding="utf-8").write(stringify_yaml(doc))


def cmd_import(opts: GlobalOpts, platform: str, from_: Optional[str] = None) -> None:
    if platform == "databricks":
        return _import_databricks(opts, from_)
    if platform == "neo4j":
        return _import_neo4j(opts)
    raise CliError(f"Unsupported import source '{platform}'. Supported: databricks, neo4j.", EXIT.config)


def _import_neo4j(opts: GlobalOpts) -> None:
    ctx = load_context(opts)
    client = neo4j_client(ctx.loaded)
    domain = opts.domain or "graph"
    labels_res = client.run("CALL db.labels() YIELD label RETURN label")
    node_labels = [str(r[0]) for r in (labels_res[0]["rows"] if labels_res else []) if r and r[0]]
    rels_res = client.run("MATCH (a)-[r]->(b) RETURN DISTINCT labels(a)[0] AS `from`, type(r) AS type, labels(b)[0] AS `to`")
    rels = [{"from": str(r[0]), "type": str(r[1]), "to": str(r[2])} for r in (rels_res[0]["rows"] if rels_res else []) if r[0] and r[1] and r[2]]
    objects = objects_from_neo4j_schema(domain, node_labels, rels, "neo4j")
    written = [write_object(ctx.root, o) for o in objects]
    if written:
        ensure_domain_registered(ctx.root, domain)
    if opts.json:
        return print_json({"from": "neo4j", "domain": domain, "imported": written})
    for rel in written:
        line(f"{pc.green('imported')} {rel}")
    line("")
    line(f"imported {len(node_labels)} entit(ies) + {len(rels)} relationship(s) into domain '{domain}'.")
    if written:
        line(pc.dim("Review the drafts (definitions + cardinality are TODO), then `registry validate`."))


def _import_databricks(opts: GlobalOpts, from_: Optional[str]) -> None:
    if not from_:
        raise CliError("import databricks requires --from <catalog.schema>", EXIT.config)
    ctx = load_context(opts)
    client = databricks_client(ctx.loaded)
    catalog, *schema_parts = from_.split(".")
    schema = ".".join(schema_parts)
    if not catalog or not schema:
        raise CliError("--from must be <catalog.schema>, e.g. main.hr", EXIT.config)
    domain = opts.domain or schema
    views = client.execute(f"SHOW VIEWS IN `{schema}`", {"catalog": catalog})
    name_col = next((i for i, c in enumerate(views["columns"]) if re.search(r"view.?name|table.?name", c, re.I)), -1)
    view_names = [r[name_col if name_col >= 0 else len(r) - 1] or "" for r in views["rows"]]
    view_names = [v for v in view_names if v]
    imported, skipped, metric_count = [], [], 0
    for name in view_names:
        res = client.execute(f"SHOW CREATE TABLE `{catalog}`.`{schema}`.`{name}`", {"catalog": catalog})
        doc = parse_metric_view_yaml((res["rows"][0][0] if res["rows"] and res["rows"][0] else "") or "")
        if not doc:
            skipped.append(name)
            continue
        try:
            r = objects_from_metric_view(name, domain, doc, from_)
            imported.append(write_object(ctx.root, r["view"]))
            for m in r["metrics"]:
                imported.append(write_object(ctx.root, m))
                metric_count += 1
        except Exception as e:  # noqa: BLE001
            skipped.append(f"{name} ({e})")
    if imported:
        ensure_domain_registered(ctx.root, domain)
    if opts.json:
        return print_json({"from": from_, "domain": domain, "imported": imported, "skipped": skipped, "metrics": metric_count})
    for rel in imported:
        line(f"{pc.green('imported')} {rel}")
    line("")
    line(f"imported {len(imported) - metric_count} metric view(s) + {metric_count} metric(s) into domain '{domain}', {len(skipped)} skipped.")
    if imported:
        line(pc.dim("Review the drafts (owner + definitions are TODO), then `registry validate`."))
