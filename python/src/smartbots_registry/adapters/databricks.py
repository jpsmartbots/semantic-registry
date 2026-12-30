"""Databricks adapter (adapter-databricks): Metric Views + Genie instructions,
SQL Statement Execution API client, metric-view import/deploy, schema profiling."""
from __future__ import annotations

import json
import re
import time
from typing import Any, Dict, List, Optional

import httpx

from .._compat import locale_key, title_case_nonempty, today
from ..adapter import Artifact, GenerateContext
from ..schema import KG_LAYERS, ContextObject, parse_context_object, to_plain
from ..yamlio import parse_yaml, stringify_yaml
from ._common import by_id, first_sentence, group_by_domain, values_text

# ---------------------------------------------------------------- metricview.ts


def _quote_fqn(parts: List[str]) -> str:
    return ".".join("`" + p.replace("`", "") + "`" for p in parts)


def _slugify(name: str) -> str:
    return re.sub(r"^_+|_+$", "", re.sub(r"[^a-z0-9]+", "_", name.lower()))


def _dbx(o: ContextObject) -> Dict[str, Any]:
    return to_plain(o.binding.databricks) if (o.binding and o.binding.databricks) else {}


def assemble_view(view: ContextObject, members: List[ContextObject]) -> Dict[str, Any]:
    """Full Metric View spec: the view supplies source/joins/dimensions, the members
    the measures (sorted by id). Pass-through attributes preserved."""
    b = _dbx(view)
    doc: Dict[str, Any] = {"version": b.get("version", "0.1"), "source": b.get("source")}
    for k in ("filter", "comment", "joins", "dimensions"):
        if k in b and b[k] is not None:
            doc[k] = b[k]
    for k, v in b.items():
        if k in ("measure", "view") or k in doc:
            continue
        doc[k] = v
    doc["measures"] = [m for m in (_dbx(mm).get("measure") for mm in by_id(members)) if m]
    return doc


def metric_view_body_yaml(doc: Dict[str, Any]) -> str:
    """Quote `on`/`off`/`yes`/`no` keys so Databricks' YAML 1.1 parser keeps them as strings."""
    return re.sub(r"^(\s*)(on|off|yes|no):(\s)", r'\1"\2":\3', stringify_yaml(doc), flags=re.I | re.M)


def metric_view_ddl(view: ContextObject, members: List[ContextObject], into: str) -> str:
    doc = assemble_view(view, members)
    if not doc.get("source") or not doc["measures"]:
        raise ValueError(f"metric_view '{view.id}' is not deployable (need source + at least one member metric).")
    name = view.id.split(".")[1] if "." in view.id else view.id
    target = _quote_fqn([*into.split("."), name])
    return f"CREATE OR REPLACE VIEW {target}\nWITH METRICS\nLANGUAGE YAML\nAS $$\n{metric_view_body_yaml(doc).rstrip()}\n$$;"


def parse_metric_view_yaml(show_create: str) -> Optional[Dict[str, Any]]:
    m = re.search(r"\$\$([\s\S]*?)\$\$", show_create)
    if not m:
        return None
    try:
        doc = parse_yaml(m.group(1))
    except Exception:  # noqa: BLE001
        return None
    return doc if isinstance(doc, dict) else None


def objects_from_metric_view(view_name: str, domain: str, doc: Dict[str, Any], from_: str) -> Dict[str, Any]:
    """Explode an imported Metric View into a `metric_view` container + one `metric` per measure."""
    slug = _slugify(view_name)
    view_id = f"view.{slug}"
    d = today()
    provenance = [{"source": f"databricks:{from_}", "ref": view_name}]
    view_comment = doc["comment"].strip() if isinstance(doc.get("comment"), str) else ""
    container: Dict[str, Any] = {"version": doc.get("version", "0.1"), "source": doc.get("source")}
    for k in ("filter", "comment", "joins", "dimensions"):
        if k in doc and doc[k] is not None:
            container[k] = doc[k]
    view = parse_context_object({
        "id": view_id,
        "type": "metric_view",
        "label": title_case_nonempty(slug),
        "definition": view_comment or f"Imported Databricks Metric View '{view_name}'. TODO: confirm the business definition.",
        "domain": domain,
        "owner": "",
        "version": "0.1.0",
        "effective_date": d,
        "status": "draft",
        "binding": {"databricks": container},
        "provenance": provenance,
    })
    measures = doc.get("measures") if isinstance(doc.get("measures"), list) else []
    metrics = []
    for m in measures:
        m_name = str(m.get("name", "measure"))
        m_slug = _slugify(m_name)
        label = m["display_name"] if isinstance(m.get("display_name"), str) and m["display_name"] else title_case_nonempty(m_slug)
        comment = m["comment"].strip() if isinstance(m.get("comment"), str) else ""
        synonyms = [str(s) for s in m["synonyms"]] if isinstance(m.get("synonyms"), list) else []
        metrics.append(parse_context_object({
            "id": f"metric.{m_slug}",
            "type": "metric",
            "label": label,
            "definition": comment or f"{label} — imported measure. TODO: confirm the business definition.",
            "domain": domain,
            "owner": "",
            "version": "0.1.0",
            "effective_date": d,
            "status": "draft",
            "synonyms": synonyms,
            "binding": {"databricks": {"view": view_id, "measure": m}},
            "provenance": provenance,
        }))
    return {"view": view, "metrics": metrics}


# ---------------------------------------------------------------- client.ts

_TERMINAL = {"SUCCEEDED", "FAILED", "CANCELED", "CLOSED"}


def _normalize_host(host: str) -> str:
    h = host.rstrip("/")
    return h if re.match(r"^https?://", h) else f"https://{h}"


class DatabricksClient:
    """Minimal SQL Statement Execution API client: run, poll to completion, return columns + rows."""

    def __init__(self, host: str, warehouse_id: str, token: str, http: Optional[httpx.Client] = None, poll_ms: int = 700):
        self.base = _normalize_host(host)
        self.warehouse_id = warehouse_id
        self.token = token
        self._http = http or httpx.Client(timeout=120)
        self.poll_ms = poll_ms

    def _headers(self) -> Dict[str, str]:
        return {"authorization": f"Bearer {self.token}", "content-type": "application/json"}

    @staticmethod
    def _json(res: httpx.Response) -> Dict[str, Any]:
        if res.status_code >= 400:
            raise RuntimeError(f"Databricks API {res.status_code}: {res.text[:300]}")
        return res.json()

    def execute(self, statement: str, ctx: Optional[Dict[str, str]] = None) -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "statement": statement,
            "warehouse_id": self.warehouse_id,
            "wait_timeout": "30s",
            "on_wait_timeout": "CONTINUE",
            "disposition": "INLINE",
            "format": "JSON_ARRAY",
        }
        if ctx and ctx.get("catalog"):
            payload["catalog"] = ctx["catalog"]
        if ctx and ctx.get("schema"):
            payload["schema"] = ctx["schema"]
        body = self._json(self._http.post(f"{self.base}/api/2.0/sql/statements", headers=self._headers(), content=json.dumps(payload)))
        while ((body.get("status") or {}).get("state") or "") not in _TERMINAL:
            time.sleep(self.poll_ms / 1000)
            body = self._json(self._http.get(f"{self.base}/api/2.0/sql/statements/{body.get('statement_id')}", headers=self._headers()))
        status = body.get("status") or {}
        if status.get("state") != "SUCCEEDED":
            msg = (status.get("error") or {}).get("message") or status.get("state") or "unknown error"
            raise RuntimeError(f"Databricks statement failed: {msg}")
        columns = [c["name"] for c in (((body.get("manifest") or {}).get("schema") or {}).get("columns") or [])]
        rows = (body.get("result") or {}).get("data_array") or []
        return {"columns": columns, "rows": rows}

    def ping(self) -> bool:
        return len(self.execute("SELECT 1")["rows"]) > 0


# ---------------------------------------------------------------- profile.ts

_NUMERIC_TYPES = re.compile(r"^(tinyint|smallint|int|integer|bigint|float|double|decimal|numeric|real)", re.I)
_TEXT_TYPES = re.compile(r"^(string|char|varchar|binary)", re.I)


def is_numeric_type(data_type: str) -> bool:
    return _NUMERIC_TYPES.match(data_type.strip()) is not None


def _is_profilable(data_type: str) -> bool:
    t = data_type.strip()
    return is_numeric_type(t) or _TEXT_TYPES.match(t) is not None or re.match(r"^(boolean|date|timestamp)", t, re.I) is not None


def _bt(name: str) -> str:
    return "`" + name.replace("`", "") + "`"


def classify_role(col: Dict[str, Any], rows_approx: float, max_distinct: float) -> str:
    near_unique = rows_approx > 0 and col["distinctApprox"] >= rows_approx * 0.95
    if near_unique:
        return "key"
    if 0 < col["distinctApprox"] <= max_distinct:
        return "dimension"
    if is_numeric_type(col["dataType"]):
        return "measure"
    return "attribute"


def stats_query(fq_table: str, columns: List[Dict[str, str]], top_n: int = 25) -> str:
    parts = ["COUNT(*) AS `__rows`"]
    for c in columns:
        if not _is_profilable(c["dataType"]):
            continue
        n = c["name"]
        parts.append(f"APPROX_COUNT_DISTINCT({_bt(n)}) AS {_bt(n + '__dc')}")
        parts.append(f"COUNT({_bt(n)}) AS {_bt(n + '__nn')}")
        if is_numeric_type(c["dataType"]):
            parts.append(f"CAST(MIN({_bt(n)}) AS STRING) AS {_bt(n + '__min')}")
            parts.append(f"CAST(MAX({_bt(n)}) AS STRING) AS {_bt(n + '__max')}")
            parts.append(f"CAST(AVG({_bt(n)}) AS STRING) AS {_bt(n + '__avg')}")
        parts.append(f"to_json(approx_top_k({_bt(n)}, {top_n})) AS {_bt(n + '__tk')}")
    return f"SELECT {', '.join(parts)} FROM {fq_table}"


def parse_top_k(blob: Optional[str]) -> List[Dict[str, Any]]:
    if not blob:
        return []
    try:
        arr = json.loads(blob)
    except ValueError:
        return []
    if not isinstance(arr, list):
        return []
    out = []
    for el in arr:
        if isinstance(el, dict):
            vals = list(el.values())
            item = el["item"] if "item" in el else (vals[0] if vals else None)
            count = el["count"] if "count" in el else (vals[1] if len(vals) > 1 else None)
        else:
            item, count = el, 0
        if item is None:
            continue
        try:
            cnt = float(count) if count is not None else 0
        except (TypeError, ValueError):
            cnt = 0
        out.append({"value": str(item), "count": int(cnt) if float(cnt).is_integer() else cnt})
    return out


def _rows_to_records(cols: List[str], rows: List[List[Any]]) -> List[Dict[str, str]]:
    return [{c: ("" if r[i] is None else str(r[i])) for i, c in enumerate(cols) if i < len(r)} for r in rows]


def _num(s: Optional[str]) -> float:
    try:
        return float(s) if s not in (None, "") else 0.0
    except ValueError:
        return 0.0


def _int_or_float(x: float) -> Any:
    return int(x) if float(x).is_integer() else x


def profile_scope(client: Any, scope: Dict[str, Any], opts: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Profile a Databricks scope (catalog.schema[.table]) into a structured report."""
    opts = opts or {}
    max_distinct = opts.get("maxDistinct") if opts.get("maxDistinct") is not None else 100
    top_n = opts.get("topN") if opts.get("topN") is not None else 25
    all_ = bool(opts.get("all", False))
    catalog, schema = scope["catalog"], scope["schema"]
    ctx = {"catalog": catalog, "schema": schema}
    table_filter = f" AND table_name = '{scope['table']}'" if scope.get("table") else ""
    tables_res = client.execute(
        f"SELECT table_name, comment FROM {_bt(catalog)}.information_schema.tables WHERE table_schema = '{schema}' AND table_type IN ('MANAGED','EXTERNAL','TABLE','BASE TABLE'){table_filter} ORDER BY table_name",
        ctx,
    )
    tables = []
    for t in _rows_to_records(tables_res["columns"], tables_res["rows"]):
        table_name = t["table_name"]
        fq = f"{_bt(catalog)}.{_bt(schema)}.{_bt(table_name)}"
        cols_res = client.execute(
            f"SELECT column_name, full_data_type, comment, is_nullable FROM {_bt(catalog)}.information_schema.columns WHERE table_schema = '{schema}' AND table_name = '{table_name}' ORDER BY ordinal_position",
            ctx,
        )
        cols = [
            {
                "name": c["column_name"],
                "dataType": c.get("full_data_type") or c.get("data_type") or "string",
                "comment": c.get("comment") or None,
                "nullable": (c.get("is_nullable") or "YES").upper() != "NO",
            }
            for c in _rows_to_records(cols_res["columns"], cols_res["rows"])
        ]
        stats = client.execute(stats_query(fq, cols, top_n), ctx)
        recs = _rows_to_records(stats["columns"], stats["rows"])
        s = recs[0] if recs else {}
        rows_approx = _num(s.get("__rows"))
        columns = []
        for c in cols:
            dc = _num(s.get(c["name"] + "__dc"))
            nn = _num(s.get(c["name"] + "__nn"))
            null_fraction = round((1 - nn / rows_approx) * 1000) / 1000 if rows_approx > 0 else 0
            role = classify_role({"dataType": c["dataType"], "distinctApprox": dc}, rows_approx, max_distinct)
            col: Dict[str, Any] = {
                "name": c["name"],
                "dataType": c["dataType"],
                "comment": c["comment"],
                "nullable": c["nullable"],
                "distinctApprox": _int_or_float(dc),
                "nullFraction": _int_or_float(null_fraction),
                "role": role,
            }
            if is_numeric_type(c["dataType"]) and (c["name"] + "__min") in s:
                col["numeric"] = {"min": s[c["name"] + "__min"], "max": s[c["name"] + "__max"], "avg": s[c["name"] + "__avg"]}
            if (all_ or role == "dimension") and dc > 0:
                parsed = parse_top_k(s.get(c["name"] + "__tk"))[:top_n]
                if parsed:
                    col["values"] = parsed
            columns.append(col)
        tables.append({"name": table_name, "comment": t.get("comment") or None, "rowsApprox": _int_or_float(rows_approx), "columns": columns})
    from .._compat import iso_now

    return {"source": f"{catalog}.{schema}", "profiledAt": iso_now(), "options": {"maxDistinct": max_distinct, "topN": top_n, "all": all_}, "tables": tables}


# ---------------------------------------------------------------- index.ts (publish)


def _name_of(o: ContextObject) -> str:
    return o.id.split(".")[1] if "." in o.id else o.id


def members_of(view: ContextObject, objects: List[ContextObject]) -> List[ContextObject]:
    return [o for o in objects if o.type == "metric" and o.binding and o.binding.databricks and o.binding.databricks.view == view.id]


def _render_metric_view(view: ContextObject, members: List[ContextObject]) -> str:
    doc = assemble_view(view, members)
    return (
        f"# {view.label} ({view.id}, v{view.version}) — generated from the semantic registry.\n"
        f"# Do not edit here; edit the registry and re-publish.\n" + metric_view_body_yaml(doc)
    )


def _table_for(o: Optional[ContextObject]) -> Optional[str]:
    if not o:
        return None
    table = _dbx(o).get("table")
    if table:
        return str(table)
    for s in o.source_mappings:
        if s.platform == "databricks":
            return s.ref
    return None


def _join_hint(rel: ContextObject, index: Dict[str, ContextObject]) -> Optional[str]:
    r = rel.relation
    st = _table_for(index.get(r.subject))
    ot = _table_for(index.get(r.object))
    b = _dbx(rel)
    if st and ot and b.get("from_key") and b.get("to_key"):
        return f"join `{st}`.{b['from_key']} = `{ot}`.{b['to_key']}"
    if st and ot:
        return f"relates `{st}` ↔ `{ot}`"
    return None


def _render_relationship_section(objects: List[ContextObject]) -> List[str]:
    rels = [o for o in objects if o.type == "relationship" and o.relation]
    if not rels:
        return []
    index = {o.id: o for o in objects}
    order = [*KG_LAYERS, "__other__"]
    groups: Dict[str, List[ContextObject]] = {}
    for r in rels:
        groups.setdefault(r.kind or "__other__", []).append(r)
    lines = ["## Relationships — how entities relate & join", "", "Use these governed relationships to join tables correctly. The KG layer names the nature of each edge.", ""]

    def key(k: str):  # noqa: ANN202
        return (order.index(k) if k in order else len(order), locale_key(k))

    for k in sorted(groups, key=key):
        title = "Unclassified" if k == "__other__" else k[:1].upper() + k[1:]
        lines += [f"### {title}", ""]
        for rel in by_id(groups[k]):
            r = rel.relation
            lines.append(f"- **{rel.label}**: `{r.subject}` → `{r.object}` ({r.cardinality}) — {first_sentence(rel.definition)}")
            hint = _join_hint(rel, index)
            if hint:
                lines.append(f"  - {hint}")
        lines.append("")
    return lines


def render_genie_instructions(domain: str, org: str, objects: List[ContextObject]) -> str:
    lines: List[str] = [
        f"# {org} — {domain} Genie Space instructions",
        "",
        "> Generated from the semantic registry. Do not edit in the Genie UI; edit",
        "> the registry and re-publish. Paste these into the Genie Space general",
        "> instructions; deploy the metric_view YAML files as Unity Catalog Metric Views.",
        "",
    ]
    for o in by_id(objects):
        lines += [f"## {o.label} (`{o.id}`, v{o.version})", "", o.definition]
        if o.counter_examples:
            lines += ["", "Scope rules:"] + [f"- {c}" for c in o.counter_examples]
        if o.synonyms:
            lines += ["", f"Synonyms: {', '.join(o.synonyms)}"]
        if o.values:
            lines += ["", f"Allowed values: {', '.join(values_text(o))}"]
        dbx = _dbx(o)
        if o.type == "metric_view" and dbx.get("source"):
            members = [m.label for m in members_of(o, objects)]
            lines += ["", f"Backed by `{dbx['source']}`. Metrics: {', '.join(members) or '(none yet)'}."]
        if o.type == "metric" and dbx.get("measure"):
            in_view = f" (in {dbx['view']})" if dbx.get("view") else ""
            lines += ["", f"Measure: `{dbx['measure']['expr']}`{in_view}."]
        lines.append("")
    lines += _render_relationship_section(objects)
    return "\n".join(lines)


class DatabricksAdapter:
    name = "databricks"

    def generate(self, objects: List[ContextObject], ctx: GenerateContext) -> List[Artifact]:
        artifacts: List[Artifact] = []
        for domain, objs in group_by_domain(objects).items():
            artifacts.append(Artifact(f"{domain}/genie_instructions.md", render_genie_instructions(domain, ctx.config.org, objs)))
            for o in objs:
                if o.type != "metric_view" or not _dbx(o).get("source"):
                    continue
                members = members_of(o, objects)
                if not members:
                    continue
                artifacts.append(Artifact(f"{domain}/metric_views/{_name_of(o)}.yaml", _render_metric_view(o, members)))
        return sorted(artifacts, key=lambda a: locale_key(a.path))


databricks_adapter = DatabricksAdapter()
databricksAdapter = databricks_adapter
metricViewDDL = metric_view_ddl
metricViewBodyYaml = metric_view_body_yaml
assembleView = assemble_view
parseMetricViewYaml = parse_metric_view_yaml
objectsFromMetricView = objects_from_metric_view
profileScope = profile_scope
classifyRole = classify_role
statsQuery = stats_query
parseTopK = parse_top_k
isNumericType = is_numeric_type
