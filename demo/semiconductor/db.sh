#!/bin/bash
# Browse the demo warehouse in DuckDB's built-in browser (read-only) at http://localhost:4213
#   Tables:        workspace > scm (14 tables)
#   Ready queries: memory > demo, or paste from db-queries.sql
# Needs internet (the browser page is loaded from ui.duckdb.org). Ctrl+C to stop.
# Only one DuckDB browser can run on a Mac at a time, whatever the port.
#   ./db.sh [--no-open]
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$(cd "$(dirname "$0")" && pwd)"
[ -d "$HOME/calder-demo" ] && [ -f "$HOME/calder.duckdb" ] || { echo "Run ./setup.sh first."; exit 1; }
PID="$(lsof -nP -tiTCP:4213 -sTCP:LISTEN 2>/dev/null | head -1)"
if [ -n "$PID" ]; then
  CMD="$(ps -o command= -p "$PID")"
  if echo "$CMD" | grep -q "calder.duckdb"; then
    echo "The Calder Ridge database browser is already running (process $PID): http://localhost:4213"
    [ "$1" = "--no-open" ] || open "http://localhost:4213"
    exit 0
  fi
  echo "Another program is using port 4213 (process $PID):"
  echo "  $CMD" | cut -c1-160
  echo "If it is another demo's database browser, stop it, then run ./db.sh again:"
  echo "  kill $PID"
  exit 1
fi
exec "$REPO/python/.venv/bin/python" -u "$HERE/db_browser.py" "$HOME/calder.duckdb" "$HOME/calder-demo" "$@"
