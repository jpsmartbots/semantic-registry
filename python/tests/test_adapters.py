"""Ports of adapter-claude, adapter-glean, adapter-neo4j and adapter-databricks tests."""
import json

import httpx
import pytest
from conftest import obj

from smartbots_registry.adapter import GenerateContext
from smartbots_registry.adapters.claude import claude_adapter
from smartbots_registry.adapters.databricks import (
    DatabricksClient,
    assemble_view,
    classify_role,
    databricks_adapter,
    metric_view_ddl,
    objects_from_metric_view,
    parse_metric_view_yaml,
    parse_top_k,
    profile_scope,
    stats_query,
)
from smartbots_registry.adapters.glean import glean_adapter
from smartbots_registry.adapters.neo4j import Neo4jClient, cypher_schema, label_for, neo4j_adapter, objects_from_neo4j_schema, rel_type_for
from smartbots_registry.config import parse_registry_config
from smartbots_registry.yamlio import parse_yaml


def ctx(org="Acme", domains=("hr",)):
    return GenerateContext(config=parse_registry_config({"org": org, "domains": list(domains)}), options={})


def hr(**p):
    p.setdefault("owner", "HR Data Office")
    return obj(**p)


# ---------------- claude ----------------
class TestClaude:
    objects = [
        hr(id="term.active_employee", type="business_term", label="Active Employee", definition="FT and PT employees with active HRMS status.",
           counter_examples=["Contractors excluded", "Approved LOA included"], synonyms=["active headcount"]),
        hr(id="entity.employee", type="entity", label="Employee"),
    ]

    def test_paths(self):
        assert [a.path for a in claude_adapter.generate(self.objects, ctx())] == ["hr.context.md", "hr.mcp.json"]

    def test_context_block(self):
        block = next(a for a in claude_adapter.generate(self.objects, ctx()) if a.path == "hr.context.md")
        for s in ("Active Employee", "FT and PT employees", "Contractors excluded", "Acme — hr context"):
            assert s in block.content

    def test_mcp_spec(self):
        spec = json.loads(next(a for a in claude_adapter.generate(self.objects, ctx()) if a.path == "hr.mcp.json").content)
        assert spec["tools"][0]["name"] == "hr_context_lookup"
        assert spec["tools"][0]["inputSchema"]["properties"]["object_id"]["enum"] == ["entity.employee", "term.active_employee"]

    def test_ontology(self):
        dept = hr(id="entity.department", type="entity", label="Department")
        member_of = hr(id="rel.member_of", type="relationship", label="Member Of", kind="authority", definition="The department an employee belongs to.",
                       relation={"subject": "entity.employee", "object": "entity.department", "cardinality": "many_to_one", "directed": True})
        arts = claude_adapter.generate([*self.objects, dept, member_of], ctx())
        block = next(a for a in arts if a.path == "hr.context.md").content
        assert "## Ontology (entities & relationships)" in block
        assert "Member Of → `entity.department` (many_to_one)" in block
        assert "### Relationships (by KG layer)" in block
        assert "**authority**" in block
        spec = json.loads(next(a for a in arts if a.path == "hr.mcp.json").content)
        tool = next(t for t in spec["tools"] if t["name"] == "hr_ontology_query")
        assert "entity.department" in tool["inputSchema"]["properties"]["entity_id"]["enum"]


# ---------------- glean ----------------
GLEAN_OBJECTS = [
    hr(id="term.active_employee", type="business_term", label="Active Employee", definition="FT/PT employees with active HRMS status.",
       synonyms=["active headcount"], counter_examples=["Contractors excluded"]),
    hr(id="entity.employee", type="entity", label="Employee", kind="factual"),
    hr(id="rel.reports_to", type="relationship", label="Reports To", kind="authority",
       relation={"subject": "entity.employee", "object": "entity.employee", "cardinality": "many_to_one", "directed": True}),
]


class TestGlean:
    def test_paths(self):
        assert [a.path for a in glean_adapter.generate(GLEAN_OBJECTS, ctx())] == ["hr.glean.json", "hr.glossary.md"]

    def test_glossary(self):
        g = next(a for a in glean_adapter.generate(GLEAN_OBJECTS, ctx()) if a.path == "hr.glossary.md").content
        for s in ("Acme — hr glossary", "FT/PT employees with active HRMS status.", "Also known as: active headcount", "Reports To → entity.employee (many_to_one)"):
            assert s in g

    def test_values(self):
        region = hr(id="term.region", type="business_term", label="Region", values=[{"value": "us-east-1", "aliases": ["North Virginia"]}, {"value": "eu-west-1", "aliases": ["Ireland"]}])
        g = next(a for a in glean_adapter.generate([region], ctx()) if a.path == "hr.glossary.md").content
        assert "Allowed values: us-east-1 (aka North Virginia), eu-west-1 (aka Ireland)" in g

    def test_documents(self):
        spec = json.loads(next(a for a in glean_adapter.generate(GLEAN_OBJECTS, ctx()) if a.path == "hr.glean.json").content)
        assert spec["datasource"] == "semantic_registry_hr"
        assert len(spec["documents"]) == 3
        emp = next(d for d in spec["documents"] if d["id"] == "entity.employee")
        assert emp["title"] == "Employee"
        assert emp["permissions"]["allowAnonymousAccess"] is True
        assert next(p for p in emp["customProperties"] if p["name"] == "kind")["value"] == "factual"


# ---------------- neo4j ----------------
class TestNeo4j:
    def test_naming(self):
        assert label_for("entity.org_hierarchy") == "OrgHierarchy"
        assert rel_type_for("rel.reports_to") == "REPORTS_TO"

    def test_cypher_schema(self):
        entities = [obj(id="entity.employee", type="entity"), obj(id="entity.department", type="entity")]
        rels = [obj(id="rel.member_of", type="relationship", relation={"subject": "entity.employee", "object": "entity.department", "cardinality": "many_to_one", "directed": True})]
        r = cypher_schema(entities, rels)
        assert "CREATE CONSTRAINT constraint_employee_id IF NOT EXISTS FOR (n:Employee) REQUIRE n.id IS UNIQUE;" in r["statements"]
        assert "CREATE CONSTRAINT constraint_department_id IF NOT EXISTS FOR (n:Department) REQUIRE n.id IS UNIQUE;" in r["statements"]
        assert "// (:Employee)-[:MEMBER_OF]->(:Department)   many_to_one" in r["script"]
        assert neo4j_adapter.generate(entities + rels, ctx())[0].path == "schema.cypher"
        assert neo4j_adapter.generate([], ctx()) == []

    def test_import(self):
        objs = objects_from_neo4j_schema("hr", ["Employee", "Department"], [{"type": "MEMBER_OF", "from": "Employee", "to": "Department"}], "neo4j")
        rel = next(o for o in objs if o.id == "rel.member_of")
        assert rel.type == "relationship"
        assert rel.relation.subject == "entity.employee"
        assert rel.relation.object == "entity.department"
        assert sorted(o.id for o in objs if o.type == "entity") == ["entity.department", "entity.employee"]

    def test_client(self):
        def handler(request: httpx.Request):
            assert str(request.url) == "https://demo.neo4j.io/db/neo4j/tx/commit"
            assert request.headers["authorization"].startswith("Basic ")
            assert json.loads(request.content)["statements"][0]["statement"] == "RETURN 1"
            return httpx.Response(200, json={"results": [{"columns": ["1"], "data": [{"row": [1]}]}], "errors": []})

        client = Neo4jClient(host="demo.neo4j.io", user="neo4j", password="pw", http=httpx.Client(transport=httpx.MockTransport(handler)))
        assert client.ping() is True

    def test_client_error(self):
        http = httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(200, json={"results": [], "errors": [{"code": "X", "message": "bad cypher"}]})))
        with pytest.raises(RuntimeError, match="bad cypher"):
            Neo4jClient(host="h", user="u", password="p", http=http).run("BAD")


# ---------------- databricks ----------------
def sales(**p):
    p.setdefault("domain", "sales")
    p.setdefault("owner", "Data Office")
    return obj(**p)


VIEW = sales(id="view.bakehouse", type="metric_view", label="Bakehouse", definition="Bakehouse sales metrics",
             binding={"databricks": {"source": "samples.bakehouse.sales_transactions", "dimensions": [{"name": "product", "expr": "source.product"}]}})
REVENUE = sales(id="metric.total_revenue", type="metric", label="Total Revenue",
                binding={"databricks": {"view": "view.bakehouse", "measure": {"name": "total_revenue", "expr": "SUM(source.totalPrice)"}}})
COUNT = sales(id="metric.transaction_count", type="metric", label="Transaction Count",
              binding={"databricks": {"view": "view.bakehouse", "measure": {"name": "transaction_count", "expr": "COUNT(source.transactionID)"}}})
TERM = sales(id="term.revenue", type="business_term", label="Revenue")
SCTX = ctx(domains=("sales",))


class TestDatabricksAdapter:
    def test_paths(self):
        paths = [a.path for a in databricks_adapter.generate([VIEW, REVENUE, COUNT, TERM], SCTX)]
        assert "sales/metric_views/bakehouse.yaml" in paths
        assert "sales/genie_instructions.md" in paths
        assert not any("total_revenue" in p for p in paths)

    def test_view_yaml(self):
        mv = next(a for a in databricks_adapter.generate([VIEW, REVENUE, COUNT], SCTX) if a.path == "sales/metric_views/bakehouse.yaml")
        doc = parse_yaml(mv.content)
        assert doc["source"] == "samples.bakehouse.sales_transactions"
        assert doc["dimensions"][0]["name"] == "product"
        assert sorted(m["name"] for m in doc["measures"]) == ["total_revenue", "transaction_count"]

    def test_skips_empty_view(self):
        empty = sales(id="view.empty", type="metric_view", binding={"databricks": {"source": "a.b.c"}})
        assert not any("metric_views/empty" in a.path for a in databricks_adapter.generate([empty], SCTX))

    def test_genie(self):
        gi = next(a for a in databricks_adapter.generate([VIEW, REVENUE, COUNT], SCTX) if a.path == "sales/genie_instructions.md").content
        for s in ("Acme — sales Genie Space instructions", "samples.bakehouse.sales_transactions", "Total Revenue", "SUM(source.totalPrice)", "(in view.bakehouse)"):
            assert s in gi

    def test_relationships_with_join_hints(self):
        emp = sales(id="entity.employee", type="entity", label="Employee", kind="factual", source_mappings=[{"platform": "databricks", "ref": "workspace.hr.dim_employee"}])
        dept = sales(id="entity.department", type="entity", label="Department", kind="factual", source_mappings=[{"platform": "databricks", "ref": "workspace.hr.dim_department"}])
        member_of = sales(id="rel.member_of", type="relationship", label="Member Of", kind="authority", definition="The department an employee belongs to.",
                          relation={"subject": "entity.employee", "object": "entity.department", "cardinality": "many_to_one", "directed": True},
                          binding={"databricks": {"from_key": "department_id", "to_key": "department_id"}})
        gi = next(a for a in databricks_adapter.generate([emp, dept, member_of], SCTX) if a.path == "sales/genie_instructions.md").content
        assert "Relationships — how entities relate & join" in gi
        assert "### Authority" in gi
        assert "`entity.employee` → `entity.department` (many_to_one)" in gi
        assert "join `workspace.hr.dim_employee`.department_id = `workspace.hr.dim_department`.department_id" in gi


REAL_SHOW_CREATE = """CREATE VIEW workspace.demo.bakehouse_metrics (total_revenue COMMENT 'x')
COMMENT 'Bakehouse franchise sales metrics'
WITH METRICS
LANGUAGE YAML
AS $$
version: 1.1
source: samples.bakehouse.sales_transactions
joins:
  - name: customers
    source: samples.bakehouse.sales_customers
    "on": source.customerID = customers.customerID
comment: "Bakehouse franchise sales metrics"
dimensions:
  - name: product
    expr: source.product
    display_name: Product
measures:
  - name: total_revenue
    expr: SUM(source.totalPrice)
    display_name: Total Revenue
    format:
      type: currency
    synonyms: [revenue, sales]
  - name: transaction_count
    expr: COUNT(source.transactionID)
    display_name: Transaction Count
$$"""


class TestMetricViewConnector:
    def test_parse_null_for_plain_view(self):
        assert parse_metric_view_yaml("CREATE VIEW a.b.c AS SELECT 1") is None

    def test_explode(self):
        doc = parse_metric_view_yaml(REAL_SHOW_CREATE)
        r = objects_from_metric_view("bakehouse_metrics", "sales", doc, "workspace.demo")
        view, metrics = r["view"], r["metrics"]
        assert view.id == "view.bakehouse_metrics"
        assert view.type == "metric_view"
        assert view.definition == "Bakehouse franchise sales metrics"
        assert view.binding.databricks.source == "samples.bakehouse.sales_transactions"
        assert len(view.binding.databricks.joins) == 1
        assert "measures" not in view.binding.databricks.to_dict() if hasattr(view.binding.databricks, "to_dict") else True
        assert sorted(m.id for m in metrics) == ["metric.total_revenue", "metric.transaction_count"]
        rev = next(m for m in metrics if m.id == "metric.total_revenue")
        assert rev.label == "Total Revenue"
        assert rev.status == "draft"
        assert rev.synonyms == ["revenue", "sales"]
        assert rev.binding.databricks.view == "view.bakehouse_metrics"
        assert rev.binding.databricks.measure.expr == "SUM(source.totalPrice)"
        assert rev.provenance[0].source == "databricks:workspace.demo"

    def test_round_trip_ddl(self):
        doc = parse_metric_view_yaml(REAL_SHOW_CREATE)
        r = objects_from_metric_view("bakehouse_metrics", "sales", doc, "x.y")
        spec = assemble_view(r["view"], r["metrics"])
        assert spec["source"] == "samples.bakehouse.sales_transactions"
        assert len(spec["joins"]) == 1
        assert sorted(m["name"] for m in spec["measures"]) == ["total_revenue", "transaction_count"]
        ddl = metric_view_ddl(r["view"], r["metrics"], "sandbox.demo")
        assert "CREATE OR REPLACE VIEW `sandbox`.`demo`.`bakehouse_metrics`" in ddl
        assert '"on":' in ddl
        import re
        assert not re.search(r"^\s*on:", ddl, re.M)
        parsed = parse_yaml(re.search(r"\$\$([\s\S]*?)\$\$", ddl).group(1))
        assert parsed["measures"][0]["display_name"]
        assert parsed["joins"][0]["name"] == "customers"
        assert parsed["joins"][0]["on"] == "source.customerID = customers.customerID"

    def test_refuses_no_members(self):
        doc = parse_metric_view_yaml(REAL_SHOW_CREATE)
        r = objects_from_metric_view("v", "d", doc, "x.y")
        with pytest.raises(ValueError, match="deployable"):
            metric_view_ddl(r["view"], [], "s.s")


class TestDatabricksClient:
    def test_execute_polls(self):
        calls = []

        def handler(request: httpx.Request):
            calls.append(f"{request.method} {request.url}")
            if request.method == "POST":
                body = json.loads(request.content)
                assert body["warehouse_id"] == "wh1" and body["catalog"] == "samples" and body["schema"] == "bakehouse"
                assert request.headers["authorization"] == "Bearer tok"
                return httpx.Response(200, json={"statement_id": "s1", "status": {"state": "RUNNING"}})
            return httpx.Response(200, json={"statement_id": "s1", "status": {"state": "SUCCEEDED"}, "manifest": {"schema": {"columns": [{"name": "one"}]}}, "result": {"data_array": [["1"]]}})

        client = DatabricksClient(host="example.databricks.com", warehouse_id="wh1", token="tok", http=httpx.Client(transport=httpx.MockTransport(handler)), poll_ms=1)
        res = client.execute("SHOW VIEWS IN `bakehouse`", {"catalog": "samples", "schema": "bakehouse"})
        assert res == {"columns": ["one"], "rows": [["1"]]}
        assert calls[0] == "POST https://example.databricks.com/api/2.0/sql/statements"
        assert "GET https://example.databricks.com/api/2.0/sql/statements/s1" in calls[1]

    def test_failure(self):
        http = httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(200, json={"statement_id": "s", "status": {"state": "FAILED", "error": {"message": "boom"}}})))
        with pytest.raises(RuntimeError, match="boom"):
            DatabricksClient(host="h", warehouse_id="w", token="t", http=http).execute("SELECT bad")


class TestProfile:
    def test_classify_role(self):
        assert classify_role({"dataType": "bigint", "distinctApprox": 1000}, 1000, 100) == "key"
        assert classify_role({"dataType": "string", "distinctApprox": 4}, 1000, 100) == "dimension"
        assert classify_role({"dataType": "double", "distinctApprox": 900}, 1000, 100) == "measure"
        assert classify_role({"dataType": "string", "distinctApprox": 600}, 1000, 100) == "attribute"

    def test_stats_query(self):
        q = stats_query("`c`.`s`.`t`", [{"name": "region", "dataType": "string"}, {"name": "amount", "dataType": "double"}], 10)
        assert "APPROX_COUNT_DISTINCT(`region`) AS `region__dc`" in q
        assert "CAST(AVG(`amount`) AS STRING) AS `amount__avg`" in q
        assert "to_json(approx_top_k(`region`, 10)) AS `region__tk`" in q

    def test_parse_top_k(self):
        assert parse_top_k('[{"item":"EMEA","count":400},{"item":"NA","count":350}]') == [{"value": "EMEA", "count": 400}, {"value": "NA", "count": 350}]
        assert parse_top_k('[{"col1":"APAC","col2":250},{"col1":null,"col2":9}]') == [{"value": "APAC", "count": 250}]
        assert parse_top_k(None) == []
        assert parse_top_k("not json") == []

    def test_profile_scope(self):
        class Mock:
            def execute(self, sql, ctx=None):
                if "information_schema.tables" in sql:
                    return {"columns": ["table_name", "comment"], "rows": [["sales", "Sales fact"]]}
                if "information_schema.columns" in sql:
                    return {"columns": ["column_name", "full_data_type", "comment", "is_nullable"],
                            "rows": [["id", "bigint", "Surrogate key", "NO"], ["region", "string", "Sales region", "YES"], ["amount", "double", "Order amount", "YES"], ["notes", "string", None, "YES"]]}
                if sql.startswith("SELECT COUNT(*) AS `__rows`"):
                    tk = '[{"item":"EMEA","count":400},{"item":"NA","count":350},{"item":"APAC","count":250}]'
                    return {"columns": ["__rows", "id__dc", "id__nn", "id__min", "id__max", "id__avg", "id__tk", "region__dc", "region__nn", "region__tk",
                                        "amount__dc", "amount__nn", "amount__min", "amount__max", "amount__avg", "amount__tk", "notes__dc", "notes__nn", "notes__tk"],
                            "rows": [["1000", "1000", "1000", "1", "1000", "500", "[]", "3", "1000", tk, "900", "1000", "1.5", "999.9", "250.4", "[]", "600", "1000", "[]"]]}
                return {"columns": [], "rows": []}

        report = profile_scope(Mock(), {"catalog": "main", "schema": "sales"})
        assert report["source"] == "main.sales"
        assert len(report["tables"]) == 1
        cols = {c["name"]: c for c in report["tables"][0]["columns"]}
        assert cols["id"]["role"] == "key"
        assert cols["region"]["role"] == "dimension"
        assert cols["amount"]["role"] == "measure"
        assert cols["notes"]["role"] == "attribute"
        assert [v["value"] for v in cols["region"]["values"]] == ["EMEA", "NA", "APAC"]
        assert "values" not in cols["amount"]
        assert cols["amount"]["numeric"]["avg"] == "250.4"
        assert "values" not in cols["notes"]
