#!/usr/bin/env python3
"""A small chat app for the semiconductor demo: the "chat app" channel on slide 4.

    python server.py <registry-dir> <warehouse.duckdb> <registry-binary> [port]

The page talks to this server; the server runs Claude (the `claude` command, using
your Claude Code login, so no API key) with exactly one connector: the semantic
registry engine. Claude gets no file, shell or web tools here, so every figure it
gives comes through the registry. Each step it takes is streamed to the page.
"""
from __future__ import annotations

import asyncio
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time

import uvicorn
import yaml
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse

DEMO, DB, REGISTRY = (os.path.expanduser(a) for a in sys.argv[1:4])
PORT = int(sys.argv[4]) if len(sys.argv) > 4 else 4100
HERE = os.path.dirname(os.path.abspath(__file__))
CLAUDE = shutil.which("claude")
SERVER = "company-metrics"

MCP_CONFIG = os.path.join(tempfile.mkdtemp(prefix="calder-chat-"), "mcp.json")
with open(MCP_CONFIG, "w") as fh:
    json.dump({"mcpServers": {SERVER: {"command": REGISTRY, "args": ["--config", DEMO, "serve", "--mcp", "--query", "--db", DB]}}}, fh)

CHAT_PROMPT = """You are answering inside Calder Ridge's internal chat app for senior leaders. Follow CLAUDE.md.

Do not narrate between tool calls. Call the tools you need, then write one final answer.

When the answer shows quarter coverage broken down by end market or by product family, put a
coverage block straight after the opening sentence, in place of a markdown table:

```coverage
{"by": "End market", "rows": [{"label": "Automotive", "plan": 210, "billed": 118, "backlog_due": 80}]}
```

Rules for the block: one row per end market or product family returned by the query, largest
plan first; amounts in $M as plain numbers; take plan, billed and backlog_due from the PLAN,
BILLED and BACKLOG_DUE buckets of the position rows; no total row (the app adds it); valid
JSON on one line. The app draws the chart and the table from it, so do not repeat the same
figures in a markdown table. Use the block only for quarter coverage."""

app = FastAPI()


def registry_status() -> dict:
    objects = []
    for path in glob.glob(os.path.join(DEMO, "domains", "*", "*", "*.yaml")):
        with open(path) as fh:
            objects.append(yaml.safe_load(fh))
    cfg = {}
    try:
        with open(os.path.join(DEMO, "registry.config.yaml")) as fh:
            cfg = yaml.safe_load(fh) or {}
    except OSError:
        pass
    drafts = [o for o in objects if o.get("status") != "approved"]
    # Link only to this demo's own registry UI and database browser, wherever they are running.
    try:
        procs = subprocess.run(["ps", "-axo", "command"], capture_output=True, text=True, timeout=5).stdout
    except (OSError, subprocess.SubprocessError):
        procs = ""
    ui = re.search(re.escape(DEMO) + r" ui --port (\d+)", procs)
    return {"org": cfg.get("org", "Demo"), "objects": len(objects), "drafts": len(drafts),
            "registry_url": f"http://localhost:{ui.group(1)}" if ui else None,
            "database_url": "http://localhost:4213" if re.search(r"db_browser\.py " + re.escape(DB), procs) else None,
            "draft_labels": sorted(f"{o['label']} v{o['version']}" for o in drafts),
            "claude": bool(CLAUDE), "warehouse": os.path.exists(DB)}


def summarise(tool: str, tool_input: dict, text: str) -> dict:
    """Turn an engine reply into one line for the page, plus the detail to show when opened."""
    try:
        data = json.loads(text)
    except (TypeError, ValueError):
        return {"summary": (text or "").strip()[:160], "ok": False}
    r = data.get("result", data) if isinstance(data, dict) else {}
    if not isinstance(r, dict):
        return {"summary": "done", "ok": True}
    if tool in ("define", "metric"):
        o = r.get("object")
        if r.get("found") and o:
            kind = {"business_term": "term", "business_rule": "rule"}.get(o.get("type"), o.get("type", ""))
            return {"ok": True, "status": o.get("status"),
                    "summary": f"{o.get('label')} · {kind} · v{o.get('version')} · {o.get('status')} · {o.get('owner')}",
                    "detail": {"id": o.get("id"), "definition": o.get("definition"), "excludes": o.get("counter_examples") or []}}
        near = [s.get("label") for s in (r.get("suggestions") or r.get("candidates") or [])[:4] if s.get("label")]
        if r.get("ambiguous"):
            return {"ok": False, "summary": "more than one match: " + ", ".join(near)}
        return {"ok": False, "summary": "not defined in the registry" + (f" (nearest: {', '.join(near)})" if near else "")}
    if tool == "resolve_value":
        if r.get("resolved"):
            return {"ok": True, "summary": f"means {r.get('canonical')}"}
        return {"ok": False, "summary": r.get("reason") or "no match"}
    if tool == "neighborhood":
        if not r.get("found", True):
            return {"ok": False, "summary": "not found"}
        nodes = [n.get("label") for n in r.get("nodes", []) if n.get("id") != r.get("center")]
        return {"ok": True, "summary": f"{len(r.get('edges', []))} relationships to " + ", ".join(nodes[:6]) + ("…" if len(nodes) > 6 else "")}
    if tool == "search":
        found = [x.get("label") for x in r.get("results", [])[:5] if x.get("label")]
        return {"ok": bool(found), "summary": (", ".join(found) if found else "nothing found")}
    if tool == "query":
        if r.get("ok"):
            n = r.get("row_count", len(r.get("rows", [])))
            return {"ok": True, "summary": f"{n} row{'s' if n != 1 else ''}",
                    "detail": {"sql": tool_input.get("sql"), "derived_from": tool_input.get("derived_from") or [],
                               "columns": r.get("columns", []), "rows": r.get("rows", [])[:15],
                               "more": n > 15, "total": n}}
        return {"ok": False, "summary": str(r.get("reason") or r.get("error") or "query refused")[:200],
                "detail": {"sql": tool_input.get("sql"), "derived_from": [], "columns": [], "rows": []}}
    if tool == "bootstrap":
        return {"ok": True, "summary": f"{len(r.get('index', []) or [])} definitions in scope"}
    return {"ok": True, "summary": "done"}


async def run_claude(message: str, session: str | None):
    def line(obj: dict) -> bytes:
        return (json.dumps(obj) + "\n").encode()

    if not CLAUDE:
        yield line({"t": "error", "message": "The `claude` command was not found on this machine."})
        return
    cmd = [CLAUDE, "-p", message, "--output-format", "stream-json", "--verbose", "--include-partial-messages",
           "--strict-mcp-config", "--mcp-config", MCP_CONFIG, "--append-system-prompt", CHAT_PROMPT]
    if session:
        cmd += ["--resume", session]
    cmd += ["--tools", "", "--allowedTools", f"mcp__{SERVER}"]
    started = time.time()
    proc = await asyncio.create_subprocess_exec(*cmd, cwd=DEMO, stdout=asyncio.subprocess.PIPE,
                                                stderr=asyncio.subprocess.PIPE, limit=16 * 1024 * 1024)
    pending: dict[str, tuple[str, dict]] = {}
    finished = False
    try:
        async for raw in proc.stdout:
            try:
                e = json.loads(raw)
            except ValueError:
                continue
            kind = e.get("type")
            if kind == "system" and e.get("subtype") == "init":
                connected = any(s.get("name") == SERVER and s.get("status") == "connected" for s in e.get("mcp_servers", []))
                yield line({"t": "start", "session": e.get("session_id"), "model": e.get("model"), "connected": connected})
            elif kind == "stream_event":
                ev = e.get("event", {})
                if ev.get("type") == "content_block_start" and ev.get("content_block", {}).get("type") == "text":
                    yield line({"t": "text_start"})
                elif ev.get("type") == "content_block_delta" and ev.get("delta", {}).get("type") == "text_delta":
                    yield line({"t": "delta", "text": ev["delta"].get("text", "")})
            elif kind == "assistant":
                for block in e.get("message", {}).get("content", []):
                    if block.get("type") == "tool_use":
                        tool = block.get("name", "").split("__")[-1]
                        pending[block["id"]] = (tool, block.get("input") or {})
                        yield line({"t": "step", "id": block["id"], "tool": tool, "input": block.get("input") or {}})
            elif kind == "user":
                content = e.get("message", {}).get("content", [])
                for block in content if isinstance(content, list) else []:
                    if block.get("type") == "tool_result" and block.get("tool_use_id") in pending:
                        tool, tool_input = pending.pop(block["tool_use_id"])
                        body = block.get("content")
                        text = body[0].get("text", "") if isinstance(body, list) and body else str(body or "")
                        yield line({"t": "step_result", "id": block["tool_use_id"], **summarise(tool, tool_input, text)})
            elif kind == "result":
                finished = True
                if e.get("is_error"):
                    yield line({"t": "error", "message": str(e.get("result") or e.get("subtype") or "Claude could not answer.")[:500]})
                else:
                    yield line({"t": "done", "session": e.get("session_id"), "text": e.get("result") or "",
                                "seconds": round(time.time() - started)})
                break
        try:  # the answer is complete; give Claude a moment to save the conversation, then move on
            await asyncio.wait_for(proc.wait(), timeout=6)
        except asyncio.TimeoutError:
            proc.terminate()
            await proc.wait()
        if not finished:
            err = (await proc.stderr.read()).decode(errors="replace").strip()
            yield line({"t": "error", "message": err[-500:] or f"Claude stopped unexpectedly (exit {proc.returncode})."})
    finally:
        if proc.returncode is None:
            proc.kill()


@app.get("/")
def index() -> FileResponse:
    return FileResponse(os.path.join(HERE, "index.html"), headers={"Cache-Control": "no-store"})


@app.get("/api/status")
def status() -> JSONResponse:
    return JSONResponse(registry_status())


@app.post("/api/chat")
async def chat(request: Request) -> StreamingResponse:
    body = await request.json()
    message = str(body.get("message") or "").strip()[:4000]
    session = body.get("session") or None
    return StreamingResponse(run_claude(message, session), media_type="application/x-ndjson",
                             headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


if __name__ == "__main__":
    print(f"Chat app → http://localhost:{PORT}   (registry {DEMO}, warehouse {DB})   Ctrl+C to stop.")
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
