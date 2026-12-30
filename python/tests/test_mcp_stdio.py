"""MCP transport smoke test: launch `registry serve --mcp` over stdio and call tools with the mcp client."""
import asyncio
import json
import sys

import pytest


def test_mcp_stdio_round_trip(fixture_root):
    from mcp import ClientSession, StdioServerParameters
    from mcp.client.stdio import stdio_client

    params = StdioServerParameters(
        command=sys.executable,
        args=["-m", "smartbots_registry.cli", "--config", fixture_root, "serve", "--mcp", "--no-watch"],
    )

    async def go():
        async with stdio_client(params) as (read, write):
            async with ClientSession(read, write) as session:
                await session.initialize()
                tools = await session.list_tools()
                names = [t.name for t in tools.tools]
                res = await session.call_tool("define", {"term": "active FTE"})
                payload = json.loads(res.content[0].text)
                amb = json.loads((await session.call_tool("define", {"term": "active headcount"})).content[0].text)
                man = json.loads((await session.call_tool("manifest", {})).content[0].text)
                return names, payload, amb, man

    names, payload, amb, man = asyncio.run(asyncio.wait_for(go(), 60))
    assert names == ["bootstrap", "define", "resolve_value", "neighborhood", "metric", "search", "manifest"]
    assert payload["registry_version"].startswith("sha256:")
    assert payload["result"]["object"]["id"] == "term.active_employee"
    assert amb["result"]["ambiguous"] is True
    assert man["result"]["counts_by_type"]["entity"] == 3
