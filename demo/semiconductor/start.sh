#!/bin/bash
# Start everything the demo shows in a browser, in one go. Ctrl+C stops all three.
#   ./start.sh [--no-open]     --no-open starts them without opening browser tabs
#   Chat app   http://localhost:4100   ask questions, see each step Claude takes
#   Registry   http://localhost:4000   the definitions, their owners, sources and the graph
#              (the next free port if 4000 is taken; the address is printed, and the chat app links to it)
#   Database   http://localhost:4213   the 14 warehouse tables and the ready queries
HERE="$(cd "$(dirname "$0")" && pwd)"
[ -d "$HOME/calder-demo" ] && [ -f "$HOME/calder.duckdb" ] || { echo "Run ./setup.sh first."; exit 1; }
trap 'kill $(jobs -p) 2>/dev/null' EXIT INT TERM
NO=""; [ "$1" = "--no-open" ] && NO="--no-open"
"$HERE/ui.sh" 4000 $NO &
"$HERE/db.sh" $NO &
sleep 2
"$HERE/chat.sh" $NO &
wait
