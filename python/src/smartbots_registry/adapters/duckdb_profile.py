"""Profile a local DuckDB file into the same report shape as the Databricks profiler.

Lets the capture flow (`registry profile` -> profiles/*.json -> semantic-discovery)
run fully offline. The file is attached read-only as catalog `workspace`, exactly
as `registry serve --query --db` does, so the names in the report are the names
governed bindings and source mappings use.
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional

from .._compat import iso_now
from .databricks import _int_or_float, _num, classify_role, is_numeric_type

CATALOG = "workspace"


def _q(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _lit(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def _connect(db_path: str):  # noqa: ANN202
    try:
        import duckdb
    except ImportError as e:  # pragma: no cover
        raise RuntimeError("duckdb is not installed (pip install 'smartbots-registry[duckdb]')") from e
    conn = duckdb.connect(":memory:")
    conn.execute(f"ATTACH {_lit(db_path)} AS {CATALOG} (READ_ONLY)")
    return conn


def profile_duckdb(db_path: str, scope: Dict[str, Any], opts: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """scope: {schema, table?}; opts: {maxDistinct?, topN?, all?} — same meaning as profile_scope."""
    opts = opts or {}
    max_distinct = opts.get("maxDistinct") if opts.get("maxDistinct") is not None else 100
    top_n = int(opts.get("topN") if opts.get("topN") is not None else 25)
    all_ = bool(opts.get("all", False))
    schema = scope["schema"]
    conn = _connect(db_path)
    try:
        where = f"table_catalog = {_lit(CATALOG)} AND table_schema = {_lit(schema)} AND table_type = 'BASE TABLE'"
        if scope.get("table"):
            where += f" AND table_name = {_lit(scope['table'])}"
        names = [r[0] for r in conn.execute(f"SELECT table_name FROM information_schema.tables WHERE {where} ORDER BY table_name").fetchall()]
        tables: List[Dict[str, Any]] = []
        for table_name in names:
            fq = f"{CATALOG}.{_q(schema)}.{_q(table_name)}"
            cols = conn.execute(
                "SELECT column_name, data_type, is_nullable FROM information_schema.columns "
                f"WHERE table_catalog = {_lit(CATALOG)} AND table_schema = {_lit(schema)} AND table_name = {_lit(table_name)} "
                "ORDER BY ordinal_position"
            ).fetchall()
            parts = ["COUNT(*)"]
            for name, data_type, _nullable in cols:
                parts += [f"APPROX_COUNT_DISTINCT({_q(name)})", f"COUNT({_q(name)})"]
                if is_numeric_type(data_type):
                    parts += [f"CAST(MIN({_q(name)}) AS VARCHAR)", f"CAST(MAX({_q(name)}) AS VARCHAR)", f"CAST(AVG({_q(name)}) AS VARCHAR)"]
            row = list(conn.execute(f"SELECT {', '.join(parts)} FROM {fq}").fetchone())
            rows_approx = _num(str(row.pop(0)))
            columns: List[Dict[str, Any]] = []
            for name, data_type, nullable in cols:
                dc, nn = _num(str(row.pop(0))), _num(str(row.pop(0)))
                numeric = None
                if is_numeric_type(data_type):
                    numeric = {"min": row.pop(0), "max": row.pop(0), "avg": row.pop(0)}
                # APPROX_COUNT_DISTINCT can overshoot on tiny tables; never report more distinct values than rows
                dc = min(dc, nn)
                role = classify_role({"dataType": data_type, "distinctApprox": dc}, rows_approx, max_distinct)
                col: Dict[str, Any] = {
                    "name": name,
                    "dataType": data_type,
                    "comment": None,
                    "nullable": str(nullable).upper() != "NO",
                    "distinctApprox": _int_or_float(dc),
                    "nullFraction": _int_or_float(round((1 - nn / rows_approx) * 1000) / 1000 if rows_approx > 0 else 0),
                    "role": role,
                }
                if numeric and numeric["min"] is not None:
                    col["numeric"] = numeric
                if (all_ or role == "dimension") and dc > 0:
                    top = conn.execute(
                        f"SELECT CAST({_q(name)} AS VARCHAR), COUNT(*) FROM {fq} WHERE {_q(name)} IS NOT NULL "
                        f"GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT {top_n}"
                    ).fetchall()
                    if top:
                        col["values"] = [{"value": v, "count": int(c)} for v, c in top]
                columns.append(col)
            tables.append({"name": table_name, "comment": None, "rowsApprox": _int_or_float(rows_approx), "columns": columns})
    finally:
        conn.close()
    return {
        "source": f"{CATALOG}.{schema}",
        "profiledAt": iso_now(),
        "options": {"maxDistinct": max_distinct, "topN": top_n, "all": all_},
        "tables": tables,
    }
