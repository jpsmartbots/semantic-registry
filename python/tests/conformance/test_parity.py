"""Conformance: the Python engine must answer byte-identically to the Node
reference engine (packages/registry/dist/index.js) on examples/org-hr.

Skipped when `node` or the built bundle is missing."""
import json
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from conftest import FIXTURE, REPO_ROOT  # noqa: E402

from smartbots_registry.rest import create_serve_app  # noqa: E402

BUNDLE = REPO_ROOT / "packages" / "registry" / "dist" / "index.js"

# (tool, body) — covers every tool, ambiguity, misses, scoping, fuzzy, value/label/alias, depths, ranking.
CALLS = [
    ("manifest", {}),
    ("bootstrap", {}),
    ("bootstrap", {"hot_terms": 1}),
    ("bootstrap", {"hot_terms": 0}),
    ("bootstrap", {"domains": ["hr"]}),
    ("bootstrap", {"domains": ["not_a_domain"]}),
    ("bootstrap", {"agent_id": "agent.nope"}),
    ("define", {"term": "term.active_employee"}),
    ("define", {"term": "Active Employee"}),
    ("define", {"term": "active FTE"}),
    ("define", {"term": "active headcount"}),  # ambiguous
    ("define", {"term": "employee"}),  # lexicon: entity
    ("define", {"term": "emplo"}),  # fuzzy, many
    ("define", {"term": "org_hier"}),  # fuzzy, one
    ("define", {"term": "active employees"}),  # fuzzy: known name covers nearly all of the query (plural)
    ("define", {"term": "seasonal employee"}),  # NOT fuzzy: a longer phrase containing a known name is a miss + suggestions
    ("neighborhood", {"entity": "remote employee"}),  # same rule for entities
    ("metric", {"metric": "adjusted headcount"}),  # and metrics
    ("define", {"term": "totally unknown concept"}),  # miss + suggestions
    ("define", {"term": "LOA rule"}),
    ("define", {"term": "Workforce"}),
    ("define", {"term": "active FTE", "domains": ["nonexistent"]}),
    ("define", {"term": "active FTE", "domains": ["hr", "finance"]}),
    ("define", {"term": "headcount"}),
    ("define", {"term": "  Active   Employee!! "}),
    ("resolve_value", {"field": "employment type", "value": "FT"}),
    ("resolve_value", {"field": "employment_type", "value": "Part Time"}),
    ("resolve_value", {"field": "term.employment_type", "value": "full_time"}),  # via value
    ("resolve_value", {"field": "worker type", "value": "Fixed-term"}),  # via label, synonym field
    ("resolve_value", {"field": "employment type", "value": "contract employee"}),  # alias with punctuation
    ("resolve_value", {"field": "employment type", "value": "gig"}),  # miss: value
    ("resolve_value", {"field": "region", "value": "x"}),  # miss: field
    ("resolve_value", {"field": "employment type", "value": "FT", "domains": ["nope"]}),
    ("neighborhood", {"entity": "employee"}),
    ("neighborhood", {"entity": "entity.employee", "depth": 2}),
    ("neighborhood", {"entity": "department", "depth": 3}),
    ("neighborhood", {"entity": "org hierarchy", "depth": 1}),
    ("neighborhood", {"entity": "employee", "kinds": ["authority"]}),
    ("neighborhood", {"entity": "employee", "kinds": ["process"]}),
    ("neighborhood", {"entity": "employee", "depth": 99}),
    ("neighborhood", {"entity": "nobody"}),
    ("neighborhood", {"entity": "e"}),  # fuzzy ambiguous
    ("neighborhood", {"entity": "employee", "domains": ["nope"]}),
    ("metric", {"metric": "headcount"}),
    ("metric", {"metric": "metric.headcount"}),
    ("metric", {"metric": "Workforce"}),
    ("metric", {"metric": "active headcount"}),
    ("metric", {"metric": "revenue"}),
    ("metric", {"metric": "head"}),
    ("search", {"query": "employee"}),
    ("search", {"query": "employee", "limit": 2}),
    ("search", {"query": "employee", "types": ["business_term"]}),
    ("search", {"query": "active headcount"}),
    ("search", {"query": "department team"}),
    ("search", {"query": "leave of absence"}),
    ("search", {"query": "HRMS"}),
    ("search", {"query": "zzz nothing"}),
    ("search", {"query": "reporting", "types": ["relationship", "entity"]}),
    ("search", {"query": "employee", "limit": 500}),
    ("search", {"query": "e"}),
]


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="module")
def roots(tmp_path_factory):
    base = tmp_path_factory.mktemp("parity")
    node_root = base / "node"
    py_root = base / "py"
    shutil.copytree(FIXTURE, node_root)
    shutil.copytree(FIXTURE, py_root)
    for r in (node_root, py_root):
        shutil.rmtree(r / ".smartbots", ignore_errors=True)
    return node_root, py_root


@pytest.fixture(scope="module")
def node_url(roots):
    node = shutil.which("node")
    if not node or not BUNDLE.exists():
        pytest.skip("node or the built Node bundle is not available")
    port = _free_port()
    proc = subprocess.Popen(
        [node, str(BUNDLE), "serve", "--port", str(port), "--config", str(roots[0]), "--no-watch"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )
    url = f"http://127.0.0.1:{port}"
    deadline = time.time() + 20
    while time.time() < deadline:
        try:
            if httpx.get(f"{url}/healthz", timeout=0.5).status_code == 200:
                break
        except Exception:  # noqa: BLE001
            time.sleep(0.1)
        if proc.poll() is not None:
            pytest.skip(f"node engine exited: {proc.stderr.read().decode()[:300]}")
    else:
        proc.kill()
        pytest.skip("node engine did not start")
    yield url
    proc.kill()


def _canon(payload: dict) -> str:
    env = dict(payload)
    env.pop("served_at", None)
    if isinstance(env.get("result"), dict):
        env["result"] = {k: v for k, v in env["result"].items() if k != "loaded_at"}  # timestamp, like served_at
    return json.dumps(env, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


def test_parity(roots, node_url):
    py = TestClient(create_serve_app(str(roots[1])))
    node_health = httpx.get(f"{node_url}/healthz").json()
    assert py.get("/healthz").json()["registry_version"] == node_health["registry_version"]

    mismatches = []
    for tool, body in CALLS:
        n = httpx.post(f"{node_url}/api/tools/{tool}", json=body, timeout=10)
        p = py.post(f"/api/tools/{tool}", json=body)
        assert n.status_code == p.status_code, (tool, body, n.status_code, p.status_code)
        if _canon(n.json()) != _canon(p.json()):
            mismatches.append((tool, body, _canon(n.json()), _canon(p.json())))
    assert not mismatches, "\n\n".join(f"{t} {b}\n node: {a}\n   py: {c}" for t, b, a, c in mismatches)

    # key order inside `result` is preserved too (not just canonical equality)
    for tool, body in CALLS[:12]:
        n = httpx.post(f"{node_url}/api/tools/{tool}", json=body, timeout=10).json()["result"]
        p = py.post(f"/api/tools/{tool}", json=body).json()["result"]
        n.pop("loaded_at", None); p.pop("loaded_at", None)
        assert json.dumps(n, ensure_ascii=False) == json.dumps(p, ensure_ascii=False), (tool, body)

    # error paths
    for tool, body, status in [("define", {}, 400), ("resolve_value", {"field": "x"}, 400), ("nope", {}, 404), ("query", {"sql": "SELECT 1"}, 403)]:
        n = httpx.post(f"{node_url}/api/tools/{tool}", json=body, timeout=10)
        p = py.post(f"/api/tools/{tool}", json=body)
        assert (n.status_code, n.json()) == (p.status_code, p.json()), (tool, body)

    # GET /api/manifest envelope
    n = httpx.get(f"{node_url}/api/manifest").json()
    p = py.get("/api/manifest").json()
    for k in ("registry_version", "org", "scope"):
        assert n[k] == p[k]
    for k in ("org", "domains", "registry_version", "counts_by_type", "tools"):
        assert n["result"][k] == p["result"][k]

    print(f"\nconformance: {len(CALLS)} tool calls identical")
