"""Port of packages/core/src/paths.test.ts"""
from smartbots_registry.paths import id_for, object_rel_path, resolve_type, slug_from_name
from smartbots_registry.schema import parse_context_object
from smartbots_registry.serialize import stringify_object
from smartbots_registry.yamlio import parse_yaml


def test_resolves_type_names_and_prefixes():
    assert resolve_type("term") == "business_term"
    assert resolve_type("business_term") == "business_term"
    assert resolve_type("rule") == "business_rule"
    assert resolve_type("nope") is None


def test_derives_slug_id_and_path():
    assert slug_from_name("term.active_employee") == "active_employee"
    assert id_for("business_term", "active_employee") == "term.active_employee"
    assert object_rel_path("hr", "business_rule", "loa") == "domains/hr/rules/loa.yaml"


def test_metric_view_type():
    assert resolve_type("view") == "metric_view"
    assert resolve_type("metric_view") == "metric_view"
    assert id_for("metric_view", "bakehouse") == "view.bakehouse"
    assert object_rel_path("sales", "metric_view", "bakehouse") == "domains/sales/metric_views/bakehouse.yaml"


def test_stringify_object_round_trips():
    obj = parse_context_object({
        "id": "term.active_employee",
        "type": "business_term",
        "label": "Active Employee",
        "definition": "FT/PT with active HRMS status.",
        "domain": "hr",
        "owner": "HR Data Office",
        "version": "2.1.0",
        "effective_date": "2026-01-15",
        "counter_examples": ["Contractors excluded"],
        "synonyms": ["active headcount"],
        "references": ["entity.employee"],
    })
    yaml = stringify_object(obj)
    reparsed = parse_context_object(parse_yaml(yaml))
    assert reparsed == obj
    assert yaml.index("id:") < yaml.index("definition:")
    assert yaml.index("definition:") < yaml.index("domain:")
    # date-like strings stay strings (YAML 1.2 core schema, like the yaml npm package)
    assert parse_yaml("d: 2026-01-15")["d"] == "2026-01-15"
    assert parse_yaml("b: yes")["b"] == "yes"
    assert parse_yaml("b: true")["b"] is True
