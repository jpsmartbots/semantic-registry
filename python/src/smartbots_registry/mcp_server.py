"""MCP transport (mcp.ts): the same deterministic tools over stdio.

Supports both the `mcp` 2.x low-level Server (constructor callbacks) and the
1.x decorator API."""
from __future__ import annotations

import sys
from typing import Any, Dict, List, Optional

from . import tools
from ._compat import json_stringify
from .client import QUERY_TOOL_SCHEMA, TOOL_SCHEMAS
from .query import run_query
from .rest import SnapshotHolder

_TITLES = {
    "bootstrap": "Bootstrap context pack",
    "define": "Define a business term",
    "resolve_value": "Canonicalize a field value",
    "neighborhood": "Explore the knowledge graph",
    "metric": "Get a governed metric",
    "search": "Search the registry",
    "query": "Execute a read-only SQL query",
    "manifest": "Registry manifest",
}


def tool_definitions(query: bool = False) -> List[Dict[str, Any]]:
    """The seven tools (+ `query` when enabled) in the order mcp.ts registers them."""
    base = {t["name"]: t for t in TOOL_SCHEMAS}
    order = ["bootstrap", "define", "resolve_value", "neighborhood", "metric", "search"]
    defs = [base[n] for n in order]
    if query:
        defs.append(QUERY_TOOL_SCHEMA)
    defs.append(base["manifest"])
    return defs


def call_tool(holder: SnapshotHolder, name: str, args: Dict[str, Any], query: bool = False, db: Optional[str] = None) -> Any:
    """Dispatch a tool call; returns the envelope (as a dict). Raises on an unknown tool."""
    snap = holder.current
    scope = {k: args[k] for k in ("agent_id", "domains") if k in args and args[k] is not None}

    def wrap(sc: Dict[str, Any], result: Any) -> Dict[str, Any]:
        return tools.envelope(snap, tools.resolve_scope(snap, sc), result)

    if name == "bootstrap":
        return wrap(scope, tools.bootstrap(snap, args))
    if name == "define":
        return wrap(scope, tools.define(snap, args))
    if name == "resolve_value":
        return wrap(scope, tools.resolve_value(snap, args))
    if name == "neighborhood":
        return wrap(scope, tools.neighborhood(snap, args))
    if name == "metric":
        return wrap(scope, tools.metric(snap, args))
    if name == "search":
        return wrap(scope, tools.search(snap, args))
    if name == "manifest":
        return wrap(scope, tools.manifest(snap))
    if name == "query" and query:
        return wrap({}, run_query({"root": holder.current.root, "db": db, "registry_version": holder.current.fingerprint}, args))
    raise ValueError(f"unknown tool '{name}'")


def _mcp_tools(defs: List[Dict[str, Any]]) -> list:
    from mcp.types import Tool, ToolAnnotations

    return [
        Tool(
            name=d["name"],
            title=_TITLES.get(d["name"]),
            description=d["description"],
            inputSchema=d["input_schema"],
            annotations=ToolAnnotations(readOnlyHint=True),
        )
        for d in defs
    ]


def build_mcp_server(holder: SnapshotHolder, query: bool = False, db: Optional[str] = None):
    """A low-level `mcp.server.Server` exposing the registry tools (same envelope as REST)."""
    from mcp.server.lowlevel import Server
    from mcp.types import CallToolResult, ListToolsResult, TextContent

    defs = tool_definitions(query)

    def result_for(name: str, arguments: Optional[Dict[str, Any]]) -> CallToolResult:
        try:
            payload = call_tool(holder, name, arguments or {}, query=query, db=db)
            return CallToolResult(content=[TextContent(type="text", text=json_stringify(payload, indent=2))])
        except Exception as e:  # noqa: BLE001
            return CallToolResult(content=[TextContent(type="text", text=str(e))], isError=True)

    if hasattr(Server, "list_tools"):  # mcp 1.x decorator API
        server = Server("semantic-registry", version="0.1.0")

        @server.list_tools()
        async def _list() -> list:  # noqa: ANN202
            return _mcp_tools(defs)

        @server.call_tool()
        async def _call(name: str, arguments: Optional[Dict[str, Any]]) -> list:  # noqa: ANN202
            return result_for(name, arguments).content

        return server

    async def on_list_tools(_ctx, _params) -> ListToolsResult:  # noqa: ANN001
        return ListToolsResult(tools=_mcp_tools(defs))

    async def on_call_tool(_ctx, params) -> CallToolResult:  # noqa: ANN001
        return result_for(params.name, params.arguments)

    return Server("semantic-registry", version="0.1.0", on_list_tools=on_list_tools, on_call_tool=on_call_tool)


async def start_mcp_stdio(holder: SnapshotHolder, query: bool = False, db: Optional[str] = None) -> None:
    """Run the MCP server on stdio. stdout is protocol — log to stderr only."""
    from mcp.server.stdio import stdio_server

    server = build_mcp_server(holder, query=query, db=db)
    sys.stderr.write(
        f"semantic-registry MCP server on stdio · {holder.current.org} · {len(holder.current.objects)} objects · {holder.current.fingerprint}{' · query enabled' if query else ''}\n"
    )
    sys.stderr.flush()
    async with stdio_server() as (read, write):
        await server.run(read, write, server.create_initialization_options())


buildMcpServer = build_mcp_server
startMcpStdio = start_mcp_stdio
