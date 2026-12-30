from __future__ import annotations

from typing import Optional

from ...adapters.databricks import members_of, metric_view_ddl
from ...adapters.neo4j import cypher_schema
from ..context import load_context
from ..errors import EXIT, CliError
from ..output import GlobalOpts, line, pc, print_json
from ..platforms import databricks_client, neo4j_client


def cmd_deploy(opts: GlobalOpts, into: Optional[str] = None) -> int:
    target = opts.target or "databricks"
    if target == "databricks":
        return _deploy_databricks(opts, into)
    if target == "neo4j":
        return _deploy_neo4j(opts)
    raise CliError(f"deploy supports --target databricks | neo4j (got '{target}').", EXIT.config)


def _deploy_databricks(opts: GlobalOpts, into: Optional[str]) -> int:
    if not into:
        raise CliError("deploy databricks requires --into <catalog.schema> (the target for the Metric Views)", EXIT.config)
    ctx = load_context(opts)
    objects = ctx.loaded.objects
    views = [o for o in objects if o.type == "metric_view" and o.binding and o.binding.databricks and o.binding.databricks.source and members_of(o, objects)]
    if not views:
        raise CliError("No deployable metric_views (need source + at least one member metric).", EXIT.config)
    plans = [{"id": v.id, "ddl": metric_view_ddl(v, members_of(v, objects), into)} for v in views]
    if opts.dry_run:
        if opts.json:
            print_json({"target": "databricks", "dryRun": True, "into": into, "deploys": plans})
            return EXIT.ok
        for p in plans:
            line(pc.bold(f"-- {p['id']} → {into}"))
            line(p["ddl"])
            line("")
        line(pc.dim(f"dry run — {len(plans)} Metric View(s) would be deployed; nothing was applied."))
        return EXIT.ok
    client = databricks_client(ctx.loaded)
    results = []
    for p in plans:
        try:
            client.execute(p["ddl"])
            results.append({"id": p["id"], "ok": True})
            if not opts.json:
                line(f"{pc.green('deployed')} {p['id']} → {into}")
        except Exception as e:  # noqa: BLE001
            results.append({"id": p["id"], "ok": False, "error": str(e)})
            if not opts.json:
                line(f"{pc.red('failed')} {p['id']}: {e}")
    if opts.json:
        print_json({"target": "databricks", "deployed": True, "into": into, "results": results})
    return EXIT.connectivity if any(not r["ok"] for r in results) else EXIT.ok


def _deploy_neo4j(opts: GlobalOpts) -> int:
    ctx = load_context(opts)
    entities = [o for o in ctx.loaded.objects if o.type == "entity"]
    relationships = [o for o in ctx.loaded.objects if o.type == "relationship"]
    if not entities:
        raise CliError("No entities to deploy as a graph schema.", EXIT.config)
    schema = cypher_schema(entities, relationships)
    if opts.dry_run:
        if opts.json:
            print_json({"target": "neo4j", "dryRun": True, "statements": schema["statements"]})
            return EXIT.ok
        line(schema["script"])
        line(pc.dim(f"dry run — {len(schema['statements'])} constraint(s) would be applied; nothing was run."))
        return EXIT.ok
    client = neo4j_client(ctx.loaded)
    client.run(schema["statements"])
    if opts.json:
        print_json({"target": "neo4j", "deployed": True, "statements": len(schema["statements"])})
        return EXIT.ok
    line(f"{pc.green('deployed')} {len(schema['statements'])} constraint(s) to Neo4j")
    return EXIT.ok
