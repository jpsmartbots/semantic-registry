"""Port of packages/core/src/graph.test.ts"""
from conftest import obj

from smartbots_registry.graph import affected_by, build_dependency_graph


def objects():
    return [
        obj(id="entity.employee", type="entity"),
        obj(id="term.active_employee", type="business_term", entities=["employee"]),
        obj(id="metric.headcount", type="metric", references=["term.active_employee"]),
    ]


def test_resolves_entity_names_and_references():
    g = build_dependency_graph(objects())
    assert list(g.forward["term.active_employee"]) == ["entity.employee"]
    assert list(g.forward["metric.headcount"]) == ["term.active_employee"]
    assert list(g.reverse["entity.employee"]) == ["term.active_employee"]


def test_transitive_blast_radius():
    g = build_dependency_graph(objects())
    assert sorted(affected_by(g, ["entity.employee"])) == ["metric.headcount", "term.active_employee"]
