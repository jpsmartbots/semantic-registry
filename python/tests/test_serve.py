"""Port of packages/serve/src/serve.test.ts"""
import os
import re

import pytest
from fastapi.testclient import TestClient

from smartbots_registry.mcp_server import build_mcp_server, tool_definitions
from smartbots_registry.query import run_query, validate_sql
from smartbots_registry.rest import create_holder, create_serve_app
from smartbots_registry.snapshot import build_snapshot
from smartbots_registry.tools import bootstrap, define, metric, neighborhood, resolve_value, search


@pytest.fixture(scope="module")
def root(tmp_path_factory):
    import shutil
    from conftest import FIXTURE

    r = tmp_path_factory.mktemp("reg-serve") / "org-hr"
    shutil.copytree(FIXTURE, r)
    shutil.rmtree(r / ".smartbots", ignore_errors=True)
    return str(r)


@pytest.fixture(scope="module")
def snap(root):
    return build_snapshot(root)


class TestSnapshotIndex:
    def test_builds_fingerprinted_index(self, snap):
        assert re.match(r"^sha256:", snap.fingerprint)
        assert len(snap.objects) == 10
        assert snap.lexicon["active fte"] == ["term.active_employee"]
        assert set(snap.lexicon["active headcount"]) >= {"metric.headcount", "term.active_employee"}
        assert "term.employment_type" in snap.value_index


class TestDefine:
    def test_resolves_by_id_label_synonym(self, snap):
        assert define(snap, {"term": "term.active_employee"})["object"]["id"] == "term.active_employee"
        assert define(snap, {"term": "Active Employee"})["object"]["id"] == "term.active_employee"
        by_syn = define(snap, {"term": "active FTE"})
        assert by_syn["found"] is True
        assert len(by_syn["object"]["counter_examples"]) > 0

    def test_ambiguity_returns_candidates(self, snap):
        amb = define(snap, {"term": "active headcount"})
        assert amb["found"] is False
        assert amb["ambiguous"] is True
        assert sorted(c["id"] for c in amb["candidates"]) == ["metric.headcount", "term.active_employee"]

    def test_miss_returns_suggestions_and_logs(self, snap, root):
        miss = define(snap, {"term": "totally unknown concept"})
        assert miss["found"] is False
        assert "suggestions" in miss
        log = os.path.join(root, ".smartbots", "serve-feedback.jsonl")
        assert os.path.exists(log)
        assert "totally unknown concept" in open(log).read()


class TestResolveValue:
    def test_canonicalizes_via_alias(self, snap):
        r = resolve_value(snap, {"field": "employment type", "value": "FT"})
        assert r["resolved"] is True
        assert r["canonical"] == "full_time"
        assert r["matched_via"] == "alias"
        assert resolve_value(snap, {"field": "employment_type", "value": "Part Time"})["canonical"] == "part_time"

    def test_miss_returns_candidates(self, snap):
        r = resolve_value(snap, {"field": "employment type", "value": "gig"})
        assert r["resolved"] is False
        assert "full_time" in [c["value"] for c in r["candidates"]]


def test_neighborhood(snap):
    n = neighborhood(snap, {"entity": "employee"})
    assert n["found"] is True
    assert "entity.department" in [x["id"] for x in n["nodes"]]
    assert {"rel.reports_to", "rel.member_of"} <= {e["id"] for e in n["edges"]}
    assert "term.active_employee" in [a["id"] for a in n["attached"]]


class TestMetricSearchBootstrap:
    def test_metric(self, snap):
        m = metric(snap, {"metric": "headcount"})
        assert m["found"] is True
        assert m["object"]["id"] == "metric.headcount"

    def test_search_ranks_exact_label_first(self, snap):
        s = search(snap, {"query": "employee"})
        assert s["results"][0]["id"] == "entity.employee"
        assert "term.active_employee" in [r["id"] for r in s["results"]]

    def test_bootstrap(self, snap):
        b = bootstrap(snap, {})
        assert len(b["ontology"]["nodes"]) == 3
        assert len(b["ontology"]["edges"]) == 2
        assert len(b["index"]) == 10
        et = next(t for t in b["hot_terms"] if t["id"] == "term.employment_type")
        assert len(et["values"]) > 0

    def test_scoping_by_domains(self, snap):
        b = bootstrap(snap, {"domains": ["not_a_domain"]})
        assert b["index"] == []
        assert b["ontology"]["nodes"] == []


class TestRest:
    def test_manifest_and_tools_with_envelope(self, root):
        client = TestClient(create_serve_app(root))
        man = client.get("/api/manifest").json()
        assert man["registry_version"].startswith("sha256:")
        assert man["result"]["counts_by_type"]["business_term"] > 0
        res = client.post("/api/tools/define", json={"term": "active FTE"})
        body = res.json()
        assert body["registry_version"].startswith("sha256:")
        assert body["result"]["object"]["id"] == "term.active_employee"
        assert client.post("/api/tools/nope", content="{}", headers={"content-type": "application/json"}).status_code == 404
        assert client.post("/api/tools/define", json={}).status_code == 400

    def test_reload_refuses_broken_registry(self, root):
        client = TestClient(create_serve_app(root))
        fp = client.get("/healthz").json()["registry_version"]
        ok = client.post("/api/reload")
        assert ok.status_code == 200 and ok.json()["ok"] is True
        f = os.path.join(root, "domains/hr/terms/active_employee.yaml")
        original = open(f).read()
        try:
            open(f, "w").write("id: [not: valid yaml\n")
            r = client.post("/api/reload")
            assert r.status_code == 409
            body = r.json()
            assert body["ok"] is False and body["registry_version"] == fp
            assert "not reloaded" in body["error"]
            assert client.get("/healthz").json()["registry_version"] == fp
        finally:
            open(f, "w").write(original)


class TestMcp:
    def test_seven_tools(self, root):
        holder = create_holder(root)
        assert build_mcp_server(holder) is not None
        assert [t["name"] for t in tool_definitions()] == ["bootstrap", "define", "resolve_value", "neighborhood", "metric", "search", "manifest"]

    def test_query_tool_enabled(self, root):
        holder = create_holder(root)
        assert build_mcp_server(holder, query=True) is not None
        assert "query" in [t["name"] for t in tool_definitions(query=True)]

    def test_list_tools_payload(self, root):
        import asyncio

        import mcp.types as t

        holder = create_holder(root)
        server = build_mcp_server(holder)
        entry = server.get_request_handler("tools/list") if hasattr(server, "get_request_handler") else None
        if entry is not None:
            handler = entry.handler if hasattr(entry, "handler") else entry[1]
            result = asyncio.run(handler(None, None))
            names = [x.name for x in result.tools]
        else:  # mcp 1.x
            handler = server.request_handlers[t.ListToolsRequest]
            names = [x.name for x in asyncio.run(handler(t.ListToolsRequest(method="tools/list"))).root.tools]
        assert names == ["bootstrap", "define", "resolve_value", "neighborhood", "metric", "search", "manifest"]


class TestQuery:
    def test_validate_sql(self):
        assert validate_sql("SELECT 1")["ok"] is True
        assert validate_sql("WITH t AS (SELECT 1) SELECT * FROM t")["ok"] is True
        assert validate_sql("DROP TABLE x")["ok"] is False
        assert validate_sql("INSERT INTO x VALUES (1)")["ok"] is False
        assert validate_sql("SELECT 1; SELECT 2")["ok"] is False
        assert validate_sql("SELECT * FROM t WHERE note = 'update'")["ok"] is False
        assert validate_sql("")["ok"] is False

    def test_row_cap(self):
        wrapped = validate_sql("SELECT * FROM t", 50)
        assert "LIMIT 50" in wrapped["sql"]
        assert "AS __q" in wrapped["sql"]
        assert validate_sql("SELECT * FROM t LIMIT 5")["sql"] == "SELECT * FROM t LIMIT 5"

    def test_run_query_with_injected_client(self, root):
        calls = []

        class C:
            def execute(self, sql, ctx=None):
                calls.append(sql)
                return {"columns": ["revenue"], "rows": [["1234.5"]]}

        r = run_query({"root": root, "client": C()}, {"sql": "SELECT SUM(x) AS revenue FROM t", "derived_from": ["metric.revenue"]})
        assert r["ok"] is True
        assert r["rows"] == [["1234.5"]]
        assert "LIMIT 100" in calls[0]
        assert "metric.revenue" in open(os.path.join(root, ".smartbots", "serve-query-log.jsonl")).read()

    def test_rest_query_disabled_and_validated(self, root):
        off = TestClient(create_serve_app(root))
        assert off.post("/api/tools/query", json={"sql": "SELECT 1"}).status_code == 403
        on = TestClient(create_serve_app(root, query=True))
        bad = on.post("/api/tools/query", json={"sql": "DROP TABLE x"})
        assert bad.status_code == 400
        assert "only SELECT" in bad.json()["result"]["error"]

    def test_duckdb_engine(self, root, tmp_path):
        duckdb = pytest.importorskip("duckdb")
        db = str(tmp_path / "w.duckdb")
        c = duckdb.connect(db)
        c.execute("CREATE SCHEMA hr; CREATE TABLE hr.emp(id INTEGER, name VARCHAR); INSERT INTO hr.emp VALUES (1,'a'),(2,NULL)")
        c.close()
        on = TestClient(create_serve_app(root, query=True, db=db))
        r = on.post("/api/tools/query", json={"sql": "SELECT * FROM workspace.hr.emp ORDER BY id", "derived_from": ["entity.employee"]})
        assert r.status_code == 200
        res = r.json()["result"]
        assert res["columns"] == ["id", "name"]
        assert res["rows"] == [["1", "a"], ["2", ""]]
        assert res["truncated_at"] == 100
