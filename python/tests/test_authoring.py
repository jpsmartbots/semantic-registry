"""Port of packages/core/src/authoring.test.ts"""
import os

import pytest

from smartbots_registry.authoring import Registry


@pytest.fixture
def root(tmp_path):
    (tmp_path / "registry.config.yaml").write_text("org: acme\nschema_version: 1\ndomains: [hr]\n")
    return str(tmp_path)


def test_refuses_non_registry(tmp_path):
    with pytest.raises(ValueError, match="Not a registry"):
        Registry.open(str(tmp_path / "nope"))


def test_adds_with_defaults(root):
    reg = Registry.open(root)
    w = reg.add(type="business_term", name="active_employee", definition="An employee on active payroll.", domain="hr",
                synonyms=["headcount"], counter_examples=["Contractors"])
    assert w.id == "term.active_employee"
    assert w.file == os.path.join("domains", "hr", "terms", "active_employee.yaml")
    assert os.path.exists(os.path.join(root, w.file))
    assert w.object.label == "Active Employee"
    assert w.object.version == "0.1.0"
    assert w.object.status == "draft"
    assert "synonyms:\n  - headcount" in open(os.path.join(root, w.file)).read()
    assert reg.get("term.active_employee").definition == "An employee on active payroll."


def test_rejects_duplicates_and_invalid(root):
    reg = Registry.open(root)
    reg.add({"type": "business_term", "name": "x", "definition": "d", "domain": "hr"})
    with pytest.raises(ValueError, match="already exists"):
        reg.add({"type": "business_term", "name": "x", "definition": "d", "domain": "hr"})
    with pytest.raises(ValueError, match="name"):
        reg.add({"type": "business_term", "definition": "d", "domain": "hr"})
    with pytest.raises(ValueError, match="definition"):
        reg.add({"type": "business_term", "name": "y", "definition": "", "domain": "hr"})


def test_upsert_list_remove_domains(root):
    reg = Registry.open(root)
    reg.add(type="business_term", name="x", definition="v1", domain="hr")
    reg.upsert(type="business_term", name="x", definition="v2", domain="hr", version="0.2.0")
    assert reg.get("term.x").definition == "v2"
    assert len(reg.list(type="business_term")) == 1

    reg.add_domain("finance").add_domain("finance")
    assert reg.config().domains == ["finance", "hr"]
    reg.add(type="entity", name="invoice", definition="A bill.", domain="finance", kind="factual")
    assert [o.id for o in reg.list(domain="finance")] == ["entity.invoice"]

    assert reg.remove("term.x") is True
    assert reg.remove("term.x") is False
    assert len(reg.list()) == 1


def test_validate_reports(root):
    reg = Registry.open(root)
    reg.add(type="business_term", name="x", definition="d", domain="hr", owner="people-ops")
    assert reg.validate().ok is True
    reg.add(type="business_term", name="y", definition="d", domain="hr", references=["term.missing"])
    v = reg.validate()
    assert v.ok is False
    assert any(p["severity"] == "error" for p in v.problems)
