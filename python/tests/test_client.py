"""Port of packages/serve/src/client.test.ts (auth, client, watcher)."""
import os
import re
import shutil
import time

import pytest

from conftest import FIXTURE
from smartbots_registry.client import AsyncContextClient, ContextClient, ContextServerError, tool_schemas
from smartbots_registry.load import load_registry
from smartbots_registry.rest import create_holder
from smartbots_registry.serve import start_serve
from smartbots_registry.watch import watch_registry


@pytest.fixture(scope="module")
def root(tmp_path_factory):
    r = tmp_path_factory.mktemp("reg-client") / "org-hr"
    shutil.copytree(FIXTURE, r)
    shutil.rmtree(r / ".smartbots", ignore_errors=True)
    return str(r)


@pytest.fixture(scope="module")
def server(root):
    started = start_serve(root, port=0, token="s3cret", watch=False)
    yield started
    started.stop()


def test_healthz_open_and_tools_need_token(server):
    import httpx

    assert httpx.get(f"{server.url}/healthz").status_code == 200
    res = httpx.post(f"{server.url}/api/tools/define", json={"term": "active employee"})
    assert res.status_code == 401


def test_wrong_token_typed_error(server):
    bad = ContextClient(url=server.url, token="nope")
    with pytest.raises(ContextServerError) as ei:
        bad.define("active employee")
    assert ei.value.status == 401


def test_client_round_trip(server):
    c = ContextClient(url=server.url, token="s3cret")
    health = c.health()
    assert re.match(r"^sha256:", health["registry_version"])
    d = c.define("active fte")
    assert d["registry_version"] == health["registry_version"]
    assert d["result"]["object"]["id"] == "term.active_employee"
    rv = c.resolve_value("employment type", "permanent")
    assert rv["result"]["resolved"] is True
    assert rv["result"]["canonical"] == "full_time"
    assert rv["result"]["matched_via"] == "alias"
    assert len(c.search("employee")["result"]["results"]) > 0
    scoped = c.define("active fte", domains=["nonexistent"])
    assert scoped["result"]["found"] is False
    assert c.manifest()["result"]["org"] == "Acme Corp"
    assert c.reload()["ok"] is True
    assert c.dispatch("metric", {"metric": "headcount"})["found"] is True


def test_default_scope_and_async(server):
    import asyncio

    scoped = ContextClient(url=server.url, token="s3cret", domains=["nonexistent"])
    assert scoped.define("active fte")["result"]["found"] is False
    assert scoped.define("active fte", domains=["hr"])["result"]["found"] is True

    async def go():
        async with AsyncContextClient(url=server.url, token="s3cret") as ac:
            d = await ac.define("active headcount")
            assert d["result"]["ambiguous"] is True
            return (await ac.health())["ok"]

    assert asyncio.run(go()) is True


def test_tool_schemas():
    anth = tool_schemas()
    assert [t["name"] for t in anth] == ["bootstrap", "define", "resolve_value", "neighborhood", "metric", "search", "manifest"]
    assert anth[1]["input_schema"]["required"] == ["term"]
    oa = ContextClient.tool_schemas("openai", query=True)
    assert oa[-1]["function"]["name"] == "query" and oa[0]["type"] == "function"


def _wait_for(cond, ms=4000):
    end = time.time() + ms / 1000
    while time.time() < end:
        if cond():
            return
        time.sleep(0.025)
    raise TimeoutError("timed out waiting for condition")


def test_watch_registry_hot_swaps_and_survives_broken_edit(root):
    holder = create_holder(root)
    before = holder.current.fingerprint
    logs = []
    handle = watch_registry(holder, logs.append, 50)
    try:
        file = os.path.join(root, load_registry(root).files["term.active_employee"])
        original = open(file).read()
        time.sleep(0.3)  # let the watcher start
        open(file, "w").write(re.sub(r"^definition: .*$", "definition: Changed by the watcher test.", original, flags=re.M))
        _wait_for(lambda: holder.current.fingerprint != before)
        assert "Changed by the watcher test." in holder.current.by_id["term.active_employee"].definition

        good = holder.current.fingerprint
        open(file, "w").write("id: [not: valid yaml\n")
        _wait_for(lambda: any("reload failed" in l for l in logs))
        assert holder.current.fingerprint == good

        open(file, "w").write(original)
        _wait_for(lambda: holder.current.fingerprint == before)
    finally:
        handle.close()
