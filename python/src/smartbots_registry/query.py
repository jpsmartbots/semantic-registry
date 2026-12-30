"""OPTIONAL execution leg (query.ts) — only mounted with `--query`. Read-only by
construction: single SELECT/WITH statements, row-capped, audit-logged."""
from __future__ import annotations

import json
import os
import re
import threading
from typing import Any, Dict, List, Optional, Protocol

from ._compat import iso_now, js_max, js_min, to_number
from .load import load_registry

DEFAULT_ROW_LIMIT = 100
MAX_ROW_LIMIT = 1000

FORBIDDEN = re.compile(
    r"\b(insert|update|delete|merge|drop|create|alter|truncate|grant|revoke|replace|copy|vacuum|optimize|refresh|set|use|call|analyze|msck)\b",
    re.I,
)


class SqlValidation(dict):
    pass


def _cap(limit: Any) -> int:
    n = js_max(1.0, js_min(to_number(limit), float(MAX_ROW_LIMIT)))
    return int(n) if n == n else 1


def validate_sql(raw: str, limit: Any = DEFAULT_ROW_LIMIT) -> Dict[str, Any]:
    """Enforce read-only shape and apply the row cap."""
    sql = re.sub(r";+\s*$", "", raw.strip())
    if not sql:
        return {"ok": False, "reason": "empty statement"}
    if ";" in sql:
        return {"ok": False, "reason": "multiple statements are not allowed"}
    if not re.match(r"^\s*(select|with)\b", sql, re.I):
        return {"ok": False, "reason": "only SELECT (or WITH ... SELECT) statements are allowed"}
    if FORBIDDEN.search(sql):
        return {"ok": False, "reason": "statement contains a write/DDL keyword — this endpoint is read-only"}
    capped = _cap(limit)
    has_limit = re.search(r"\blimit\s+\d+\b", sql, re.I) is not None
    return {"ok": True, "sql": sql if has_limit else f"SELECT * FROM (\n{sql}\n) AS __q LIMIT {capped}"}


class QueryClient(Protocol):
    def execute(self, statement: str, ctx: Optional[Dict[str, str]] = None) -> Dict[str, Any]: ...


def client_from_config(root: str) -> QueryClient:
    """Databricks client from adapters.config.yaml options + environment."""
    from .adapters.databricks import DatabricksClient

    loaded = load_registry(root)
    entry = loaded.adapters.adapters.get("databricks")
    opts = entry.options if entry else {}
    host = os.environ.get("DATABRICKS_HOST") or opts.get("host")
    warehouse_id = os.environ.get("DATABRICKS_WAREHOUSE_ID") or opts.get("warehouse_id")
    token = os.environ.get("DATABRICKS_TOKEN")
    if not host or not warehouse_id:
        raise RuntimeError("Databricks host/warehouse not configured (run `registry connect databricks`).")
    if not token:
        raise RuntimeError("DATABRICKS_TOKEN is not set in the server's environment.")
    return DatabricksClient(host=str(host), warehouse_id=str(warehouse_id), token=token)


_duck_conns: Dict[str, Any] = {}
_duck_lock = threading.Lock()


class _DuckDBClient:
    """One cached read-only DuckDB connection per db file, attached as catalog `workspace`."""

    def __init__(self, db_path: str):
        self.db_path = db_path

    def _conn(self):  # noqa: ANN202
        with _duck_lock:
            conn = _duck_conns.get(self.db_path)
            if conn is None:
                try:
                    import duckdb
                except ImportError as e:  # pragma: no cover
                    raise RuntimeError("duckdb is not installed (pip install 'smartbots-registry[duckdb]')") from e
                conn = duckdb.connect(":memory:")
                conn.execute(f"ATTACH '{self.db_path.replace(chr(39), chr(39) * 2)}' AS workspace (READ_ONLY)")
                _duck_conns[self.db_path] = conn
            return conn

    def execute(self, statement: str, ctx: Optional[Dict[str, str]] = None) -> Dict[str, Any]:
        conn = self._conn()
        with _duck_lock:
            cur = conn.cursor()
            try:
                cur.execute(statement)
                columns = [d[0] for d in (cur.description or [])]
                rows = [["" if c is None else str(c) for c in row] for row in cur.fetchall()]
            finally:
                cur.close()
        return {"columns": columns, "rows": rows}


def duckdb_client(db_path: str) -> QueryClient:
    return _DuckDBClient(db_path)


def run_query(opts: Dict[str, Any], inp: Dict[str, Any]) -> Dict[str, Any]:
    """opts: {root, db?, client?, registry_version?}; inp: {sql, derived_from?, limit?}"""
    root = opts["root"]
    limit = inp.get("limit")
    limit = DEFAULT_ROW_LIMIT if limit is None else limit
    v = validate_sql(inp["sql"], limit)
    if not v["ok"]:
        return {"ok": False, "error": v["reason"]}
    try:
        client = opts.get("client") or (duckdb_client(opts["db"]) if opts.get("db") else client_from_config(root))
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": str(e)}
    try:
        result = client.execute(v["sql"])
    except Exception as e:  # noqa: BLE001
        _audit(root, {"registry_version": opts.get("registry_version"), "sql": v["sql"], "derived_from": inp.get("derived_from"), "error": str(e)})
        return {"ok": False, "error": str(e), "sql": v["sql"]}
    rows: List[List[str]] = result["rows"]
    _audit(root, {"registry_version": opts.get("registry_version"), "sql": v["sql"], "derived_from": inp.get("derived_from"), "rows": len(rows)})
    return {
        "ok": True,
        "sql": v["sql"],
        "columns": result["columns"],
        "rows": rows,
        "row_count": len(rows),
        "truncated_at": _cap(limit),
    }


def _audit(root: str, entry: Dict[str, Any]) -> None:
    try:
        file = os.path.join(root, ".smartbots", "serve-query-log.jsonl")
        os.makedirs(os.path.dirname(file), exist_ok=True)
        with open(file, "a", encoding="utf-8") as fh:
            fh.write(json.dumps({"ts": iso_now(), **{k: v for k, v in entry.items() if v is not None}}, ensure_ascii=False, separators=(",", ":")) + "\n")
    except Exception:  # noqa: BLE001
        pass


validateSql = validate_sql
runQuery = run_query
