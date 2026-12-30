"""REST transport (rest.ts) as a FastAPI app: same routes, status codes, bodies."""
from __future__ import annotations

import hmac
import json
import re
import threading
from typing import Any, Dict, Optional

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response

from . import tools
from ._compat import falsy, js_string, json_stringify
from .load import load_registry
from .problems import has_errors
from .query import run_query
from .snapshot import ServeSnapshot, build_snapshot

BODY_LIMIT = 1024 * 1024  # express.json({ limit: "1mb" })


class SnapshotHolder:
    """Mutable holder so /reload can hot-swap the snapshot without restarting.

    Startup serves whatever loads; a *reload* refuses a registry with load errors
    and keeps the previous snapshot live."""

    def __init__(self, root: str):
        self.root = root
        self.current: ServeSnapshot = build_snapshot(root)
        self._lock = threading.Lock()

    def reload(self) -> ServeSnapshot:
        with self._lock:
            loaded = load_registry(self.root)
            if has_errors(loaded.problems):
                errs = [p for p in loaded.problems if p["severity"] == "error"][:3]
                why = "; ".join(f"{p.get('file') or p.get('objectId') or 'registry'}: {p['message']}" for p in errs)
                raise RuntimeError(f"registry has errors — not reloaded: {why}")
            self.current = build_snapshot(self.root)
            return self.current


def create_holder(root: str) -> SnapshotHolder:
    return SnapshotHolder(root)


class JSResponse(JSONResponse):
    """JSON exactly as `res.json()` renders it (compact, raw unicode, 1.0 → 1)."""

    def render(self, content: Any) -> bytes:
        return json_stringify(content).encode("utf-8")


_BEARER = re.compile(r"^Bearer\s+(.+)$", re.I)


async def _read_body(request: Request) -> Any:
    """express.json(): parse when the content-type is JSON; else `{}`. Invalid JSON → 400."""
    ctype = request.headers.get("content-type", "")
    raw = await request.body()
    if len(raw) > BODY_LIMIT:
        return JSResponse({"error": "request entity too large"}, status_code=413)
    if not raw or "json" not in ctype.lower():
        return {}
    try:
        return json.loads(raw)
    except ValueError as e:
        return JSResponse({"error": f"invalid JSON body: {e}"}, status_code=400)


def _scope_of(request: Request, body: Dict[str, Any]) -> Dict[str, Any]:
    agent = body.get("agent_id")
    if agent is None:
        agent = request.query_params.get("agent_id")
    domains = body.get("domains")
    if domains is None:
        qd = request.query_params.get("domains")
        domains = qd.split(",") if isinstance(qd, str) else None
    scope: Dict[str, Any] = {}
    if agent is not None:
        scope["agent_id"] = agent
    if domains is not None:
        scope["domains"] = domains
    return scope


def create_serve_app(root: str, query: bool = False, db: Optional[str] = None, token: Optional[str] = None,
                     holder: Optional[SnapshotHolder] = None) -> FastAPI:
    """Build the REST app. `app.state.holder` exposes the snapshot holder."""
    holder = holder or create_holder(root)
    app = FastAPI(title="semantic-registry", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.holder = holder

    if token:
        expected = token.encode("utf-8")

        @app.middleware("http")
        async def require_token(request: Request, call_next):  # noqa: ANN001, ANN202
            if request.url.path == "/healthz":
                return await call_next(request)
            m = _BEARER.match(request.headers.get("authorization", ""))
            given = (m.group(1) if m else "").encode("utf-8")
            if len(given) == len(expected) and hmac.compare_digest(given, expected):
                return await call_next(request)
            return JSResponse({"error": "unauthorized: send `Authorization: Bearer <token>`"}, status_code=401)

    @app.get("/healthz")
    async def healthz() -> Response:
        return JSResponse({"ok": True, "registry_version": holder.current.fingerprint})

    @app.get("/api/manifest")
    async def api_manifest() -> Response:
        snap = holder.current
        return JSResponse(tools.envelope(snap, snap.domains, tools.manifest(snap)))

    @app.post("/api/reload")
    async def api_reload() -> Response:
        try:
            snap = holder.reload()
            return JSResponse({"ok": True, "registry_version": snap.fingerprint, "loaded_at": snap.loaded_at})
        except Exception as e:  # noqa: BLE001
            return JSResponse({"ok": False, "error": str(e), "registry_version": holder.current.fingerprint}, status_code=409)

    @app.post("/api/tools/{name}")
    async def api_tool(name: str, request: Request) -> Response:
        snap = holder.current
        body = await _read_body(request)
        if isinstance(body, Response):
            return body
        if not isinstance(body, dict):
            body = {}
        scope = _scope_of(request, body)
        resolved_scope = tools.resolve_scope(snap, scope)
        try:
            if name == "manifest":
                return JSResponse(tools.envelope(snap, resolved_scope, tools.manifest(snap)))
            if name == "bootstrap":
                return JSResponse(tools.envelope(snap, resolved_scope, tools.bootstrap(snap, {**scope, "hot_terms": body.get("hot_terms")})))
            if name == "define":
                if falsy(body.get("term")):
                    return JSResponse({"error": "term is required"}, status_code=400)
                return JSResponse(tools.envelope(snap, resolved_scope, tools.define(snap, {**scope, "term": js_string(body["term"])})))
            if name == "resolve_value":
                if falsy(body.get("field")) or body.get("value") is None:
                    return JSResponse({"error": "field and value are required"}, status_code=400)
                return JSResponse(tools.envelope(snap, resolved_scope, tools.resolve_value(snap, {**scope, "field": js_string(body["field"]), "value": js_string(body["value"])})))
            if name == "neighborhood":
                if falsy(body.get("entity")):
                    return JSResponse({"error": "entity is required"}, status_code=400)
                return JSResponse(tools.envelope(snap, resolved_scope, tools.neighborhood(snap, {**scope, "entity": js_string(body["entity"]), "depth": body.get("depth"), "kinds": body.get("kinds")})))
            if name == "metric":
                if falsy(body.get("metric")):
                    return JSResponse({"error": "metric is required"}, status_code=400)
                return JSResponse(tools.envelope(snap, resolved_scope, tools.metric(snap, {**scope, "metric": js_string(body["metric"])})))
            if name == "search":
                if falsy(body.get("query")):
                    return JSResponse({"error": "query is required"}, status_code=400)
                return JSResponse(tools.envelope(snap, resolved_scope, tools.search(snap, {**scope, "query": js_string(body["query"]), "types": body.get("types"), "limit": body.get("limit")})))
            if name == "query":
                if not query:
                    return JSResponse({"error": "SQL execution is disabled on this server. Start it with `registry serve --query` to enable the read-only query tool."}, status_code=403)
                if falsy(body.get("sql")):
                    return JSResponse({"error": "sql is required"}, status_code=400)
                r = run_query({"root": root, "db": db, "registry_version": snap.fingerprint}, {"sql": js_string(body["sql"]), "derived_from": body.get("derived_from"), "limit": body.get("limit")})
                return JSResponse(tools.envelope(snap, resolved_scope, r), status_code=200 if r["ok"] else 400)
            return JSResponse({"error": f"unknown tool '{name}'"}, status_code=404)
        except Exception as e:  # noqa: BLE001
            return JSResponse({"error": str(e)}, status_code=500)

    return app


createServeApp = create_serve_app
createHolder = create_holder
