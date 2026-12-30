from __future__ import annotations

import json
import os
from typing import Optional

from ...adapters.databricks import profile_scope
from ..context import load_context
from ..errors import EXIT, CliError
from ..output import GlobalOpts, line, pc, print_json
from ..platforms import databricks_client


def cmd_profile(opts: GlobalOpts, platform: str, from_: Optional[str] = None, all_: bool = False,
                max_distinct: Optional[str] = None, top: Optional[str] = None, db: Optional[str] = None) -> None:
    if platform not in ("databricks", "duckdb"):
        raise CliError(f"Unsupported profile source '{platform}'. Supported: databricks, duckdb.", EXIT.config)
    popts = {"all": bool(all_), "maxDistinct": float(max_distinct) if max_distinct else None, "topN": int(float(top)) if top else None}
    ctx = load_context(opts)
    if platform == "duckdb":
        # local file, attached as catalog `workspace` (same as `serve --query --db`)
        if not db:
            raise CliError("profile duckdb requires --db <file>", EXIT.config)
        if not from_:
            raise CliError("profile duckdb requires --from <schema[.table]>", EXIT.config)
        db_path = os.path.expanduser(db)
        if not os.path.exists(db_path):
            raise CliError(f"No such DuckDB file: {db_path}", EXIT.config)
        parts = [p for p in from_.split(".") if p != "workspace"]
        schema, table = (parts + [None, None])[:2]
        from ...adapters.duckdb_profile import profile_duckdb

        catalog = "workspace"
        report = profile_duckdb(db_path, {"schema": schema, "table": table}, popts)
    else:
        if not from_:
            raise CliError("profile databricks requires --from <catalog.schema[.table]>", EXIT.config)
        parts = from_.split(".")
        catalog, schema, table = (parts + [None, None, None])[:3]
        if not catalog or not schema:
            raise CliError("--from must be <catalog.schema> (optionally .table)", EXIT.config)
        client = databricks_client(ctx.loaded)
        report = profile_scope(client, {"catalog": catalog, "schema": schema, "table": table}, popts)
    rel = os.path.join("profiles", f"{catalog}.{schema}.json")
    os.makedirs(os.path.join(ctx.root, "profiles"), exist_ok=True)
    open(os.path.join(ctx.root, rel), "w", encoding="utf-8").write(json.dumps(report, indent=2, ensure_ascii=False) + "\n")
    if opts.json:
        return print_json({"wrote": rel, "tables": len(report["tables"])})
    line(f"{pc.green('wrote')} {rel}")
    for t in report["tables"]:
        dims = sum(1 for c in t["columns"] if c["role"] == "dimension")
        with_values = sum(1 for c in t["columns"] if c.get("values"))
        line(f"  {pc.bold(t['name'])} — {len(t['columns'])} cols · {dims} dimension(s) · {with_values} value set(s)")
    line("")
    line(pc.dim("Now let Claude read profiles/*.json → draft entities, terms (with value sets), relationships."))
