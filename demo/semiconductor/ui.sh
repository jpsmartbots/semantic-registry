#!/bin/bash
# Open the registry UI (catalog, object pages, knowledge graph) on http://localhost:4000
#   ./ui.sh [port] [--no-open]
# If the port is taken (for example by another demo's registry), the next free one is used.
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
PORT="${1:-4000}"
case "$PORT" in --*) set -- 4000 "$@"; PORT=4000 ;; esac
RUNNING="$(pgrep -fl "calder-demo ui --port" | sed -n 's/.*--port \([0-9]*\).*/\1/p' | head -1)"
if [ -n "$RUNNING" ]; then
  echo "The Calder Ridge registry is already running: http://localhost:$RUNNING"
  [ "$2" = "--no-open" ] || open "http://localhost:$RUNNING"
  exit 0
fi
while lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; do
  echo "Port $PORT is in use by another program; trying $((PORT + 10))."
  PORT=$((PORT + 10))
done
echo "Calder Ridge registry → http://localhost:$PORT"
exec "$REPO/python/.venv/bin/registry" --config "$HOME/calder-demo" ui --port "$PORT" "${@:2}"
