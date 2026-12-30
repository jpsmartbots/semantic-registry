"""Port of packages/registry-ui/src/server/server.test.ts"""
import os
import subprocess

import pytest
from fastapi.testclient import TestClient

from smartbots_registry.ui.app import create_app


def git(root, *args):
    return subprocess.run(["git", *args], cwd=root, check=True, capture_output=True, text=True).stdout


def git_init(root):
    git(root, "init")
    git(root, "config", "user.email", "test@example.com")
    git(root, "config", "user.name", "Test")
    git(root, "add", "-A")
    git(root, "commit", "-m", "initial")
    git(root, "branch", "-M", "main")


class TestReadApi:
    def test_registry_snapshot(self, fixture_root):
        c = TestClient(create_app(fixture_root))
        data = c.get("/api/registry").json()
        assert data["config"]["org"] == "Acme Corp"
        assert len(data["objects"]) == 10
        assert data["problemCounts"]["errors"] == 0
        assert data["readOnly"] is False

    def test_graph(self, fixture_root):
        g = TestClient(create_app(fixture_root)).get("/api/graph").json()
        assert "entity.department" in [n["id"] for n in g["nodes"]]
        rt = next(e for e in g["edges"] if e["id"] == "rel.reports_to")
        assert rt["subject"] == "entity.employee" and rt["object"] == "entity.employee" and rt["cardinality"] == "many_to_one"

    def test_schema(self, fixture_root):
        d = TestClient(create_app(fixture_root)).get("/api/schema").json()
        assert "business_term" in d["types"]
        assert d["idPrefixes"]["business_term"] == "term"
        assert "claude" in d["platformSuggestions"]

    def test_object(self, fixture_root):
        d = TestClient(create_app(fixture_root)).get("/api/objects/entity.employee").json()
        assert d["object"]["label"] == "Employee"
        assert "term.active_employee" in d["referencedBy"]
        assert d["file"] == "domains/hr/entities/employee.yaml"

    def test_plan_and_spa(self, fixture_root):
        c = TestClient(create_app(fixture_root))
        assert len(c.get("/api/plan").json()["added"]) == 10
        r = c.get("/")
        assert r.status_code == 200 and "<div id=\"root\">" in r.text
        assert c.get("/some/client/route").status_code == 200
        assert c.get("/api/objects/nope").status_code == 404


class TestWriteApi:
    def test_put_updates(self, fixture_root):
        c = TestClient(create_app(fixture_root))
        obj = c.get("/api/objects/term.active_employee").json()["object"]
        obj["definition"] = "An edited definition from the authoring UI."
        assert c.put("/api/objects/term.active_employee", json=obj).status_code == 200
        assert "An edited definition from the authoring UI." in open(os.path.join(fixture_root, "domains/hr/terms/active_employee.yaml")).read()

    def test_put_rejects_mismatched_id(self, fixture_root):
        c = TestClient(create_app(fixture_root))
        assert c.put("/api/objects/term.active_employee", json={"id": "term.other"}).status_code == 400

    def test_post_create_delete_bulk(self, fixture_root):
        c = TestClient(create_app(fixture_root))
        obj = {"id": "term.ui_created", "type": "business_term", "label": "UI Created", "definition": "made in the UI", "domain": "hr", "owner": "", "version": "0.1.0", "effective_date": "2026-01-01", "status": "draft"}
        r = c.post("/api/objects", json=obj)
        assert r.status_code == 201
        assert r.json()["file"] == "domains/hr/terms/ui_created.yaml"
        assert c.post("/api/objects", json=obj).status_code == 409
        bad = c.post("/api/objects", json={"id": "term.bad", "type": "business_term"})
        assert bad.status_code == 422 and len(bad.json()["problems"]) > 0
        b = c.post("/api/objects/bulk", json={"ids": ["term.active_employee"], "patch": {"owner": "QA Bot"}}).json()
        assert b["results"][0]["ok"] is True
        assert "QA Bot" in open(os.path.join(fixture_root, "domains/hr/terms/active_employee.yaml")).read()
        assert c.delete("/api/objects/term.ui_created").status_code == 200
        assert c.get("/api/objects/term.ui_created").status_code == 404


def test_read_only_mode(fixture_root):
    c = TestClient(create_app(fixture_root, read_only=True))
    assert c.put("/api/objects/term.active_employee", json={"id": "term.active_employee"}).status_code == 404
    assert c.post("/api/objects", json={"id": "term.x"}).status_code == 404
    assert c.post("/api/git/propose", json={"message": "x", "branch": "edit/x"}).status_code == 404
    assert c.get("/api/schema").json()["readOnly"] is True


def test_propose_commits_scoped_branch(fixture_root):
    git_init(fixture_root)
    c = TestClient(create_app(fixture_root))
    obj = c.get("/api/objects/term.active_employee").json()["object"]
    obj["definition"] = "Proposed edit."
    c.put("/api/objects/term.active_employee", json=obj)
    open(os.path.join(fixture_root, "UNRELATED.txt"), "w").write("should not be committed")
    assert "domains/hr/terms/active_employee.yaml" in c.get("/api/changes").json()["changes"]
    assert c.post("/api/git/propose", json={"message": "x", "branch": "main"}).status_code == 400
    ok = c.post("/api/git/propose", json={"message": "propose edit", "branch": "edit/test", "push": False})
    assert ok.status_code == 200
    assert ok.json()["committed"] is True and ok.json()["branch"] == "edit/test"
    files = git(fixture_root, "show", "--name-only", "--pretty=format:", "HEAD")
    assert "domains/hr/terms/active_employee.yaml" in files and "UNRELATED.txt" not in files


def test_branches(fixture_root):
    git_init(fixture_root)
    c = TestClient(create_app(fixture_root))
    start = c.get("/api/branches").json()
    assert start["current"] == "main" and "main" in start["branches"]
    r = c.post("/api/git/switch", json={"name": "attempt/alt-model", "create": True})
    assert r.status_code == 200 and r.json()["branch"] == "attempt/alt-model"
    listed = c.get("/api/branches").json()
    assert listed["current"] == "attempt/alt-model" and {"main", "attempt/alt-model"} <= set(listed["branches"])
    back = c.post("/api/git/switch", json={"name": "main", "create": False})
    assert back.status_code == 200 and back.json()["branch"] == "main"
    assert c.post("/api/git/switch", json={"name": "does-not-exist", "create": False}).status_code == 400
    assert c.post("/api/git/switch", json={"name": "main", "create": True}).status_code == 400
