from __future__ import annotations

from ..context import resolve_root
from ..output import GlobalOpts, line, pc


def cmd_ui(opts: GlobalOpts, port: int = 4000, open_: bool = True, read_only: bool = False, block: bool = True):
    """Launch the git-backed authoring UI over the current registry."""
    from ...ui.server import start_server

    root = resolve_root(opts)
    started = start_server(root, port=port, open_browser=open_, read_only=read_only)
    line(f"{pc.green('registry ui')} → {pc.bold(started.url)}   {pc.dim(f'(serving {root})')}")
    line(pc.dim("Read-only viewer. Author on the terminal (`registry …`). Press Ctrl+C to stop.") if read_only
         else pc.dim("Authoring UI — edits stay in your working tree; use “Propose changes” to open a branch/PR. Ctrl+C to stop."))
    if block:
        started.wait()
    return started
