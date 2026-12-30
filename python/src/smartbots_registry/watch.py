"""Hot-reload the snapshot when registry files change on disk (watch.ts)."""
from __future__ import annotations

import re
import sys
import threading
from typing import Callable, Optional

from .rest import SnapshotHolder

IGNORED = re.compile(r"(^|[\\/])(node_modules|dist|\.smartbots|\.git)([\\/]|$)")
_WATCHED = re.compile(r"\.(ya?ml|json)$", re.I)


def _default_log(msg: str) -> None:
    sys.stderr.write(msg + "\n")
    sys.stderr.flush()


class WatchHandle:
    def __init__(self, stop: threading.Event, thread: threading.Thread):
        self._stop = stop
        self._thread = thread

    def close(self) -> None:
        self._stop.set()
        self._thread.join(timeout=5)


def _relevant(change: int, path: str) -> bool:  # noqa: ARG001
    return not IGNORED.search(path) and _WATCHED.search(path) is not None


def watch_registry(holder: SnapshotHolder, log: Optional[Callable[[str], None]] = None, debounce_ms: int = 300) -> WatchHandle:
    """Rebuild the snapshot on YAML/JSON changes under the registry root. A rebuild
    that fails keeps serving the last good snapshot."""
    from watchfiles import watch

    log = log or _default_log
    stop = threading.Event()
    root = holder.current.root

    def run() -> None:
        try:
            for _changes in watch(root, watch_filter=_relevant, debounce=debounce_ms, step=50, stop_event=stop, recursive=True):
                before = holder.current.fingerprint
                try:
                    snap = holder.reload()
                    if snap.fingerprint != before:
                        log(f"registry reloaded · {len(snap.objects)} objects · {snap.fingerprint}")
                except Exception as e:  # noqa: BLE001
                    log(f"registry reload failed (still serving {before}): {e}")
        except Exception as e:  # noqa: BLE001
            if not stop.is_set():
                log(f"registry watch error: {e}")

    t = threading.Thread(target=run, name="registry-watch", daemon=True)
    t.start()
    return WatchHandle(stop, t)


watchRegistry = watch_registry
