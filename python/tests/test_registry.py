"""Port of packages/core/src/registry.test.ts"""
from conftest import loaded, obj

from smartbots_registry.graph import build_dependency_graph
from smartbots_registry.hash import hash_object
from smartbots_registry.manifest import build_manifest
from smartbots_registry.plan import has_changes, plan
from smartbots_registry.validate import validate_registry


def codes(problems):
    return [p["code"] for p in problems]


class TestValidateRegistry:
    def test_flags_orphaned_references_as_errors(self):
        reg = loaded([obj(id="metric.headcount", type="metric", references=["term.missing"])])
        problems = validate_registry(reg)
        assert any(p["code"] == "orphaned-ref" and p["severity"] == "error" for p in problems)

    def test_warns_on_prefix_mismatch_and_unknown_domain(self):
        reg = loaded([obj(id="term.thing", type="metric", domain="finance")])
        problems = validate_registry(reg)
        assert "id-prefix" in codes(problems)
        assert "unknown-domain" in codes(problems)

    def test_detects_changed_definition_without_bump(self):
        original = obj(id="term.active_employee", type="business_term", definition="v1")
        manifest = build_manifest([original])
        edited = obj(id="term.active_employee", type="business_term", definition="v2")
        assert "unbumped-change" in codes(validate_registry(loaded([edited]), manifest))

    def test_detects_version_downgrades(self):
        published = obj(id="term.x", type="business_term", version="2.0.0")
        manifest = build_manifest([published])
        downgraded = obj(id="term.x", type="business_term", version="1.0.0")
        assert "version-downgrade" in codes(validate_registry(loaded([downgraded]), manifest))

    def test_clean_when_bump_accompanies_change(self):
        original = obj(id="term.x", type="business_term", definition="v1", version="1.0.0")
        manifest = build_manifest([original])
        bumped = obj(id="term.x", type="business_term", definition="v2", version="1.1.0")
        problems = validate_registry(loaded([bumped]), manifest)
        assert [p for p in problems if p["severity"] == "error"] == []


class TestMetricViewContainer:
    view = obj(id="view.bakehouse", type="metric_view", binding={"databricks": {"source": "samples.bakehouse.sales_transactions", "dimensions": []}})
    revenue = obj(id="metric.total_revenue", type="metric", binding={"databricks": {"view": "view.bakehouse", "measure": {"name": "total_revenue", "expr": "SUM(x)"}}})

    def test_view_plus_member_clean(self):
        problems = validate_registry(loaded([self.view, self.revenue]))
        assert not any(p["severity"] == "error" for p in problems)

    def test_errors_when_view_missing(self):
        orphan = obj(id="metric.x", type="metric", binding={"databricks": {"view": "view.missing", "measure": {"name": "x", "expr": "SUM(y)"}}})
        problems = validate_registry(loaded([orphan]))
        assert any(p["code"] == "orphaned-ref" and p["severity"] == "error" for p in problems)

    def test_errors_when_view_has_no_source(self):
        bad = obj(id="view.bad", type="metric_view", binding={"databricks": {}})
        assert "binding-source-required" in codes(validate_registry(loaded([bad])))

    def test_links_metric_to_view_in_graph(self):
        g = build_dependency_graph([self.view, self.revenue])
        assert "view.bakehouse" in g.forward["metric.total_revenue"]
        assert "metric.total_revenue" in g.reverse["view.bakehouse"]


class TestRelationships:
    employee = obj(id="entity.employee", type="entity")
    department = obj(id="entity.department", type="entity")
    reports_to = obj(id="rel.reports_to", type="relationship", relation={"subject": "entity.employee", "object": "entity.employee", "cardinality": "many_to_one", "directed": True})

    def test_validates_relationship(self):
        problems = validate_registry(loaded([self.employee, self.reports_to]))
        assert not any(p["severity"] == "error" for p in problems)

    def test_errors_on_missing_endpoint(self):
        bad = obj(id="rel.x", type="relationship", relation={"subject": "entity.employee", "object": "entity.missing", "cardinality": "one_to_one", "directed": True})
        problems = validate_registry(loaded([self.employee, bad]))
        assert any(p["code"] == "orphaned-ref" and p["severity"] == "error" for p in problems)

    def test_warns_when_endpoint_not_entity(self):
        term = obj(id="term.x", type="business_term")
        rel = obj(id="rel.y", type="relationship", relation={"subject": "entity.employee", "object": "term.x", "cardinality": "one_to_one", "directed": True})
        assert "relation-non-entity" in codes(validate_registry(loaded([self.employee, term, rel])))

    def test_links_relationship_to_entities(self):
        g = build_dependency_graph([self.employee, self.department, self.reports_to])
        assert "entity.employee" in g.forward["rel.reports_to"]
        assert "rel.reports_to" in g.reverse["entity.employee"]

    def test_warns_on_duplicate_value(self):
        dup = obj(id="term.region", type="business_term", values=[{"value": "us-east-1", "aliases": ["North Virginia"]}, {"value": "us-east-1", "aliases": []}])
        problems = validate_registry(loaded([dup]))
        assert any(p["code"] == "duplicate-value" and p["severity"] == "warning" for p in problems)
        assert not any(p["severity"] == "error" for p in problems)

    def test_kg_layer(self):
        known = obj(id="entity.a", type="entity", kind="risk")
        assert "unknown-kind" not in codes(validate_registry(loaded([known])))
        custom = obj(id="entity.b", type="entity", kind="regulatory")
        problems = validate_registry(loaded([custom]))
        assert any(p["code"] == "unknown-kind" and p["severity"] == "warning" for p in problems)
        assert not any(p["severity"] == "error" for p in problems)


class TestPlan:
    def test_classifies_added_changed_blast_radius(self):
        employee_v1 = obj(id="entity.employee", type="entity", version="1.0.0")
        term = obj(id="term.active_employee", type="business_term", entities=["employee"], target_platforms=["claude"])
        manifest = build_manifest([employee_v1, term])
        employee_v2 = obj(id="entity.employee", type="entity", version="2.0.0")
        result = plan(loaded([employee_v2, term]), manifest)
        assert has_changes(result)
        assert [c["id"] for c in result["changed"]] == ["entity.employee"]
        assert result["changed"][0]["level"] == "major"
        assert result["breakingCount"] == 1
        assert "term.active_employee" in result["affectedObjects"]
        assert "claude" in result["affectedPlatforms"]

    def test_no_changes(self):
        a = obj(id="term.x", type="business_term")
        assert not has_changes(plan(loaded([a]), build_manifest([a])))

    def test_everything_added_without_manifest(self):
        a = obj(id="term.x", type="business_term")
        assert [c["id"] for c in plan(loaded([a]))["added"]] == ["term.x"]


class TestHashObject:
    def test_stable_and_ignores_version(self):
        a = obj(id="term.x", type="business_term", version="1.0.0", synonyms=["a", "b"])
        b = obj(id="term.x", type="business_term", version="9.9.9", synonyms=["a", "b"])
        assert hash_object(a) == hash_object(b)

    def test_ignores_provenance(self):
        bare = obj(id="term.x", type="business_term", definition="d")
        sourced = obj(id="term.x", type="business_term", definition="d", provenance=[{"source": "workshop 2026-06-12", "quote": "we call it RCF"}])
        assert hash_object(sourced) == hash_object(bare)

    def test_ignores_lifecycle_metadata(self):
        draft = obj(id="term.x", type="business_term", definition="d", status="draft", owner="")
        approved = obj(id="term.x", type="business_term", definition="d", status="approved", owner="HR Data Office", effective_date="2027-01-01")
        assert hash_object(approved) == hash_object(draft)


class TestOwnerGovernance:
    def test_draft_without_owner_warns(self):
        problems = validate_registry(loaded([obj(id="term.x", type="business_term", status="draft", owner="")]))
        assert any(p["code"] == "owner-missing" and p["severity"] == "warning" for p in problems)
        assert not any(p["severity"] == "error" for p in problems)

    def test_owner_required_to_approve(self):
        problems = validate_registry(loaded([obj(id="term.x", type="business_term", status="approved", owner="")]))
        assert any(p["code"] == "owner-required" and p["severity"] == "error" for p in problems)
