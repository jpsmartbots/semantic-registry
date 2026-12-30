#!/bin/bash
# Browse the demo warehouse in DuckDB's built-in UI (read-only) at http://localhost:4213
# Tables are under workspace → recon. Needs internet the first time (downloads the UI). Ctrl+C to stop.
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
exec "$REPO/python/.venv/bin/python" - "$HOME/recon-demo.duckdb" <<'PY'
import sys, time, webbrowser
import duckdb
con = duckdb.connect(":memory:")
con.execute(f"ATTACH '{sys.argv[1]}' AS workspace (READ_ONLY)")
con.execute("USE workspace.recon")
con.execute("INSTALL ui")
con.execute("LOAD ui")
print(con.execute("CALL start_ui_server()").fetchone()[0])
webbrowser.open("http://localhost:4213")
print("Tables: workspace > recon.  Ctrl+C to stop.")
try:
    while True:
        time.sleep(3600)
except KeyboardInterrupt:
    pass
PY
