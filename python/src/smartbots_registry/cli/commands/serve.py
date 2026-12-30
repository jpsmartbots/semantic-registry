from __future__ import annotations

import os
from typing import Optional

from ..context import resolve_root
from ..output import GlobalOpts, line, pc

LOOPBACK = {"127.0.0.1", "localhost", "::1"}


def cmd_serve(opts: GlobalOpts, port: int = 7000, host: Optional[str] = None, token: Optional[str] = None, watch: bool = True,
              mcp: bool = False, query: bool = False, db: Optional[str] = None, block: bool = True):
    """Serve the registry to agents over REST (default) or MCP stdio (--mcp)."""
    from ...serve import start_serve

    root = resolve_root(opts)
    host = host or "127.0.0.1"
    token = token or os.environ.get("REGISTRY_TOKEN") or None
    started = start_serve(root, port=port, host=host, token=token, watch=watch, mcp=mcp, query=query, db=db)
    if started.mode == "mcp-stdio":
        return started
    line(f"{pc.green('registry serve')} → {pc.bold(started.url)}   {pc.dim(f'({started.objects} objects · {started.fingerprint})')}")
    line(pc.dim(f"{'auth: bearer token required' if token else 'auth: none'} · {'auto-reload on file changes' if started.watching else 'reload: POST /api/reload'}"))
    if host not in LOOPBACK and not token:
        line(pc.yellow(f"warning: listening on {host} with no token — anyone on this network can read the registry. Set REGISTRY_TOKEN or --token."))
    line(pc.dim("REST: POST /api/tools/{bootstrap|define|resolve_value|neighborhood|metric|search} · GET /api/manifest"))
    line(pc.dim("MCP (any agent): claude mcp add semantic-registry -- registry serve --mcp   · Ctrl+C to stop."))
    if block:
        started.wait()
    return started
