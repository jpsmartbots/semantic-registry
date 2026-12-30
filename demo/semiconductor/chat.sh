#!/bin/bash
# The demo chat app (slide 4, "Chat app") on http://localhost:4100
# Claude answers through the semantic registry only and the page shows every step it takes.
# Uses your Claude Code login (no API key). Ctrl+C to stop.
#   ./chat.sh [port] [--no-open]
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$(cd "$(dirname "$0")" && pwd)"
PORT=4100; OPEN=1
for a in "$@"; do case "$a" in --no-open) OPEN=0 ;; *) PORT="$a" ;; esac; done
[ -d "$HOME/calder-demo" ] && [ -f "$HOME/calder.duckdb" ] || { echo "Run ./setup.sh first."; exit 1; }
command -v claude >/dev/null || { echo "The 'claude' command is not on your PATH. Install Claude Code and sign in first."; exit 1; }
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Port $PORT is already in use. The chat app may already be running: http://localhost:$PORT"
  echo "Or pick another port: ./chat.sh 4101"; exit 1
fi
[ "$OPEN" = 1 ] && (sleep 1.5; open "http://localhost:$PORT") &
exec "$REPO/python/.venv/bin/python" -u "$HERE/chat/server.py" "$HOME/calder-demo" "$HOME/calder.duckdb" "$REPO/python/.venv/bin/registry" "$PORT"
