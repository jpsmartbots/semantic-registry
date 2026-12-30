from __future__ import annotations

import os
from typing import Any, Dict, Optional, Tuple

from ...yamlio import parse_yaml, stringify_yaml
from ..context import resolve_root
from ..errors import EXIT, CliError
from ..output import GlobalOpts, line, pc

ADAPTERS_FILE = "adapters.config.yaml"


def _read_config(root: str) -> Tuple[str, Dict[str, Any]]:
    path = os.path.join(root, ADAPTERS_FILE)
    doc = parse_yaml(open(path, encoding="utf-8").read()) if os.path.exists(path) else {}
    doc = doc or {}
    doc.setdefault("adapters", {})
    return path, doc


def cmd_connect(opts: GlobalOpts, platform: str, host: Optional[str] = None, warehouse: Optional[str] = None, database: Optional[str] = None) -> None:
    root = resolve_root(opts)
    if platform == "databricks":
        if not host or not warehouse:
            raise CliError("connect databricks requires --host <workspace-host> and --warehouse <id>", EXIT.config)
        path, doc = _read_config(root)
        prev = (doc["adapters"].get("databricks") or {}).get("options") or {}
        doc["adapters"]["databricks"] = {"enabled": True, "options": {**prev, "host": host, "warehouse_id": warehouse}}
        open(path, "w", encoding="utf-8").write(stringify_yaml(doc))
        line(f"{pc.green('saved')} databricks connection to {ADAPTERS_FILE}")
        line(pc.dim(f"  host: {host} · warehouse: {warehouse}"))
        if os.environ.get("DATABRICKS_TOKEN"):
            try:
                from ...adapters.databricks import DatabricksClient

                ok = DatabricksClient(host=host, warehouse_id=warehouse, token=os.environ["DATABRICKS_TOKEN"]).ping()
                line(pc.green("✓ connectivity ok") if ok else pc.yellow("connected, but SELECT 1 returned no rows"))
            except Exception as e:  # noqa: BLE001
                line(pc.yellow(f"connection check failed: {e}"))
        else:
            line(pc.dim("  set DATABRICKS_TOKEN to enable import/deploy."))
        return
    if platform == "neo4j":
        if not host:
            raise CliError("connect neo4j requires --host <bolt/https host> [--database <db>]", EXIT.config)
        path, doc = _read_config(root)
        prev = (doc["adapters"].get("neo4j") or {}).get("options") or {}
        doc["adapters"]["neo4j"] = {"enabled": True, "options": {**prev, "host": host, "database": database or "neo4j"}}
        open(path, "w", encoding="utf-8").write(stringify_yaml(doc))
        line(f"{pc.green('saved')} neo4j connection to {ADAPTERS_FILE}")
        line(pc.dim(f"  host: {host} · database: {database or 'neo4j'}"))
        line(pc.dim("  set NEO4J_USER / NEO4J_PASSWORD to enable import/deploy."))
        return
    raise CliError(f"Unsupported platform '{platform}'. Supported: databricks, neo4j.", EXIT.config)
