"""Start the semantic serving plane over a registry (serve/src/index.ts)."""
from __future__ import annotations

import asyncio
import socket
import threading
import time
from dataclasses import dataclass
from typing import Optional

import uvicorn

from .rest import SnapshotHolder, create_holder, create_serve_app
from .watch import WatchHandle, watch_registry


@dataclass
class StartedServe:
    mode: str  # "http" | "mcp-stdio"
    objects: int
    fingerprint: str
    watching: bool
    url: Optional[str] = None
    holder: Optional[SnapshotHolder] = None
    server: Optional[uvicorn.Server] = None
    watcher: Optional[WatchHandle] = None
    thread: Optional[threading.Thread] = None

    def wait(self) -> None:
        """Block until the server stops (Ctrl+C)."""
        try:
            while self.thread and self.thread.is_alive():
                self.thread.join(0.5)
        except KeyboardInterrupt:
            pass
        finally:
            self.stop()

    def stop(self) -> None:
        if self.watcher:
            self.watcher.close()
            self.watcher = None
        if self.server:
            self.server.should_exit = True
        if self.thread:
            self.thread.join(timeout=5)
            self.thread = None


def _shown_host(host: str) -> str:
    shown = "localhost" if host in ("0.0.0.0", "::") else host
    return f"[{shown}]" if ":" in shown else shown


def start_serve(root: str, port: int = 7000, host: str = "127.0.0.1", token: Optional[str] = None, watch: bool = True,
                mcp: bool = False, query: bool = False, db: Optional[str] = None) -> StartedServe:
    """Start the context engine. HTTP mode runs uvicorn in a background thread and
    returns once it is listening; MCP mode runs on stdio and blocks until EOF."""
    if mcp:
        from .mcp_server import start_mcp_stdio

        holder = create_holder(root)
        watcher = watch_registry(holder) if watch else None
        try:
            asyncio.run(start_mcp_stdio(holder, query=query, db=db))
        finally:
            if watcher:
                watcher.close()
        return StartedServe(mode="mcp-stdio", objects=len(holder.current.objects), fingerprint=holder.current.fingerprint, watching=watch, holder=holder)

    holder = create_holder(root)
    app = create_serve_app(root, query=query, db=db, token=token, holder=holder)
    config = uvicorn.Config(app, host=host, port=port, log_level="warning", access_log=False)
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, name="registry-serve", daemon=True)
    thread.start()
    deadline = time.time() + 15
    while not server.started:
        if not thread.is_alive():
            raise RuntimeError(f"could not listen on {host}:{port}")
        if time.time() > deadline:
            raise RuntimeError("server did not start in time")
        time.sleep(0.02)
    actual_port = port
    if port == 0:
        for s in server.servers:
            for sock in s.sockets:
                if sock.family in (socket.AF_INET, socket.AF_INET6):
                    actual_port = sock.getsockname()[1]
    watcher = watch_registry(holder) if watch else None
    return StartedServe(
        mode="http",
        url=f"http://{_shown_host(host)}:{actual_port}",
        objects=len(holder.current.objects),
        fingerprint=holder.current.fingerprint,
        watching=watcher is not None,
        holder=holder,
        server=server,
        watcher=watcher,
        thread=thread,
    )


startServe = start_serve
