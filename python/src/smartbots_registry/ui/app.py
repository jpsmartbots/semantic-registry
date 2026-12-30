"""FastAPI app for the authoring UI: /api routes + the prebuilt web assets (SPA)."""
from __future__ import annotations

import json
import os
from typing import Any, Dict, Optional

from fastapi import APIRouter, FastAPI, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from ..graph import build_dependency_graph
from ..load import load_registry
from ..manifest import load_manifest
from ..paths import FOLDER_BY_TYPE
from ..plan import plan
from ..schema import ID_PREFIX_BY_TYPE, OBJECT_STATUSES, OBJECT_TYPES, to_plain
from ..validate import validate_registry
from .git import commit_and_push, get_git_info, list_branches, switch_branch
from .write import delete_object, validate_candidate, write_object

PROTECTED_BRANCHES = {"main", "master"}
BODY_LIMIT = 1024 * 1024


def resolve_web_dir() -> Optional[str]:
    """Prebuilt React assets: smartbots_registry/ui_static (wheel) or the repo's dist/web (dev)."""
    here = os.path.dirname(os.path.abspath(__file__))
    candidates = [
        os.path.join(here, "..", "ui_static"),
        os.path.join(here, "..", "..", "..", "..", "packages", "registry-ui", "dist", "web"),
    ]
    for c in candidates:
        if os.path.exists(os.path.join(c, "index.html")):
            return os.path.normpath(c)
    return None


def _json(content: Any, status: int = 200) -> Response:
    return JSONResponse(content, status_code=status)


async def _body(request: Request) -> Any:
    raw = await request.body()
    if len(raw) > BODY_LIMIT:
        return _json({"error": "request entity too large"}, 413)
    if not raw:
        return {}
    try:
        return json.loads(raw)
    except ValueError as e:
        return _json({"error": f"invalid JSON body: {e}"}, 400)


def create_routes(root: str, read_only: bool = False) -> APIRouter:
    r = APIRouter()

    @r.get("/schema")
    async def schema() -> Response:
        adapters = load_registry(root).adapters
        enabled = [n for n, v in adapters.adapters.items() if v.enabled]
        suggestions = list(dict.fromkeys([*enabled, "glean", "powerbi", "neo4j"]))
        return _json({
            "types": list(OBJECT_TYPES),
            "idPrefixes": ID_PREFIX_BY_TYPE,
            "folders": FOLDER_BY_TYPE,
            "statuses": list(OBJECT_STATUSES),
            "platformSuggestions": suggestions,
            "readOnly": read_only,
        })

    @r.get("/registry")
    async def registry() -> Response:
        loaded = load_registry(root)
        problems = validate_registry(loaded, load_manifest(root))
        return _json({
            "config": to_plain(loaded.config),
            "git": get_git_info(root),
            "readOnly": read_only,
            "objects": [{"id": o.id, "type": o.type, "label": o.label, "version": o.version, "owner": o.owner, "status": o.status, "domain": o.domain} for o in loaded.objects],
            "problemCounts": {
                "errors": sum(1 for p in problems if p["severity"] == "error"),
                "warnings": sum(1 for p in problems if p["severity"] == "warning"),
            },
            "problems": problems,
        })

    @r.get("/objects/bulk")
    async def _bulk_get_guard() -> Response:
        return _json({"error": "Object 'bulk' not found"}, 404)

    @r.get("/objects/{id}")
    async def get_object(id: str) -> Response:  # noqa: A002
        loaded = load_registry(root)
        obj = loaded.index.get(id)
        if not obj:
            return _json({"error": f"Object '{id}' not found"}, 404)
        graph = build_dependency_graph(loaded.objects)
        return _json({
            "object": obj.to_dict(),
            "references": sorted(graph.forward.get(obj.id, ())),
            "referencedBy": sorted(graph.reverse.get(obj.id, ())),
            "file": loaded.files.get(obj.id),
        })

    @r.get("/plan")
    async def get_plan() -> Response:
        return _json(plan(load_registry(root), load_manifest(root)))

    @r.get("/graph")
    async def graph() -> Response:
        loaded = load_registry(root)
        nodes = [{"id": o.id, "label": o.label, "domain": o.domain, "status": o.status, **({"kind": o.kind} if o.kind is not None else {})} for o in loaded.objects if o.type == "entity"]
        edges = [
            {"id": o.id, "label": o.label, "subject": o.relation.subject, "object": o.relation.object, "cardinality": o.relation.cardinality, "status": o.status, **({"kind": o.kind} if o.kind is not None else {})}
            for o in loaded.objects
            if o.type == "relationship" and o.relation
        ]
        return _json({"nodes": nodes, "edges": edges})

    @r.get("/git/status")
    async def git_status() -> Response:
        return _json(get_git_info(root))

    @r.get("/branches")
    async def branches() -> Response:
        return _json(list_branches(root))

    @r.get("/changes")
    async def changes() -> Response:
        info = get_git_info(root)
        return _json({"isRepo": info["isRepo"], "branch": info["branch"], "hasRemote": info["hasRemote"], "changes": [f for f in info["changedFiles"] if f.startswith("domains/")]})

    if read_only:
        return r

    @r.post("/objects/bulk")
    async def bulk(request: Request) -> Response:
        body = await _body(request)
        if isinstance(body, Response):
            return body
        ids = body.get("ids") if isinstance(body, dict) else None
        patch = body.get("patch") if isinstance(body, dict) else None
        if not isinstance(ids, list) or not isinstance(patch, dict):
            return _json({"error": "body must be { ids: string[], patch: object }"}, 400)
        loaded = load_registry(root)
        results = []
        for id_ in ids:
            existing = loaded.index.get(id_)
            if not existing:
                results.append({"id": id_, "ok": False, "problems": [{"severity": "error", "code": "not-found", "message": f"'{id_}' not found"}]})
                continue
            candidate = {**existing.to_dict(), **patch}
            v = validate_candidate(root, candidate, is_new=False)
            if not v["object"]:
                results.append({"id": id_, "ok": False, "problems": v["problems"]})
                continue
            results.append({"id": id_, "ok": True, "file": write_object(root, v["object"]), "problems": v["problems"]})
        return _json({"results": results})

    @r.put("/objects/{id}")
    async def put_object(id: str, request: Request) -> Response:  # noqa: A002
        body = await _body(request)
        if isinstance(body, Response):
            return body
        if not isinstance(body, dict) or body.get("id") != id:
            return _json({"error": "body.id must match the :id in the path"}, 400)
        v = validate_candidate(root, body, is_new=False)
        if not v["object"]:
            return _json({"problems": v["problems"]}, 422)
        return _json({"ok": True, "file": write_object(root, v["object"]), "problems": v["problems"]})

    @r.post("/objects")
    async def post_object(request: Request) -> Response:
        body = await _body(request)
        if isinstance(body, Response):
            return body
        v = validate_candidate(root, body, is_new=True)
        if not v["object"]:
            dup = any(p["code"] == "duplicate-id" for p in v["problems"])
            return _json({"problems": v["problems"]}, 409 if dup else 422)
        return _json({"ok": True, "file": write_object(root, v["object"]), "problems": v["problems"]}, 201)

    @r.delete("/objects/{id}")
    async def del_object(id: str) -> Response:  # noqa: A002
        loaded = load_registry(root)
        obj = loaded.index.get(id)
        if not obj:
            return _json({"error": f"Object '{id}' not found"}, 404)
        return _json({"ok": True, "file": delete_object(root, obj)})

    @r.post("/git/propose")
    async def propose(request: Request) -> Response:
        body = await _body(request)
        if isinstance(body, Response):
            return body
        body = body if isinstance(body, dict) else {}
        message, branch, push = body.get("message"), body.get("branch"), body.get("push")
        if not message or not branch:
            return _json({"error": "message and branch are required"}, 400)
        if branch in PROTECTED_BRANCHES:
            return _json({"error": f"refusing to commit onto protected branch '{branch}' — use a feature branch"}, 400)
        info = get_git_info(root)
        paths = [f for f in info["changedFiles"] if f.startswith("domains/")]
        if not paths:
            return _json({"error": "no pending registry changes to propose"}, 400)
        result = commit_and_push(root, message, branch=branch, push=bool(push), paths=paths)
        return _json(result, 200 if result["ok"] else 400)

    @r.post("/git/switch")
    async def switch(request: Request) -> Response:
        body = await _body(request)
        if isinstance(body, Response):
            return body
        body = body if isinstance(body, dict) else {}
        name, create = body.get("name"), body.get("create")
        if not name:
            return _json({"error": "name is required"}, 400)
        if create and name in PROTECTED_BRANCHES:
            return _json({"error": f"cannot create a protected branch named '{name}'"}, 400)
        result = switch_branch(root, name, create=bool(create))
        return _json(result, 200 if result["ok"] else 400)

    return r


def create_app(root: str, read_only: bool = False) -> FastAPI:
    """The UI server app for a registry rooted at `root` (no listen — testable)."""
    app = FastAPI(title="semantic-registry-ui", docs_url=None, redoc_url=None, openapi_url=None)
    app.include_router(create_routes(root, read_only=read_only), prefix="/api")

    @app.api_route("/api/{rest:path}", methods=["GET", "POST", "PUT", "DELETE", "PATCH"])
    async def api_404(rest: str) -> Response:
        return _json({"error": f"Cannot route /api/{rest}"}, 404)

    web_dir = resolve_web_dir()
    if web_dir:
        app.mount("/assets", StaticFiles(directory=os.path.join(web_dir, "assets")), name="assets") if os.path.isdir(os.path.join(web_dir, "assets")) else None
        index = os.path.join(web_dir, "index.html")

        @app.get("/{rest:path}")
        async def spa(rest: str) -> Response:
            candidate = os.path.normpath(os.path.join(web_dir, rest))
            if rest and candidate.startswith(web_dir) and os.path.isfile(candidate):
                return FileResponse(candidate)
            return FileResponse(index)

    return app


createApp = create_app
