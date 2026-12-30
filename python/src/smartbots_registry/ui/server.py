from __future__ import annotations

import subprocess
import sys
import threading
import time
from dataclasses import dataclass
from typing import Optional

import uvicorn

from .app import create_app


@dataclass
class StartedServer:
    url: str
    port: int
    server: uvicorn.Server
    thread: threading.Thread

    def wait(self) -> None:
        try:
            while self.thread.is_alive():
                self.thread.join(0.5)
        except KeyboardInterrupt:
            pass
        finally:
            self.stop()

    def stop(self) -> None:
        self.server.should_exit = True
        self.thread.join(timeout=5)


def _open_browser(url: str) -> None:
    cmd = "open" if sys.platform == "darwin" else ("start" if sys.platform == "win32" else "xdg-open")
    try:
        subprocess.Popen([cmd, url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, shell=(sys.platform == "win32"))
    except Exception:  # noqa: BLE001
        pass


def start_server(root: str, port: int = 4000, open_browser: bool = False, read_only: bool = False, host: str = "127.0.0.1") -> StartedServer:
    """Start the authoring server; returns once it is listening."""
    app = create_app(root, read_only=read_only)
    server = uvicorn.Server(uvicorn.Config(app, host=host, port=port, log_level="warning", access_log=False))
    thread = threading.Thread(target=server.run, name="registry-ui", daemon=True)
    thread.start()
    deadline = time.time() + 15
    while not server.started:
        if not thread.is_alive():
            raise RuntimeError(f"could not listen on {host}:{port}")
        if time.time() > deadline:
            raise RuntimeError("UI server did not start in time")
        time.sleep(0.02)
    actual = port
    if port == 0:
        for s in server.servers:
            for sock in s.sockets:
                actual = sock.getsockname()[1]
    url = f"http://localhost:{actual}"
    if open_browser:
        _open_browser(url)
    return StartedServer(url=url, port=actual, server=server, thread=thread)


startServer = start_server
