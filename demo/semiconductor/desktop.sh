#!/bin/bash
# Connect (or disconnect) the Claude desktop app's Chat tab to the demo engine.
#   desktop.sh add      adds MCP server "company-metrics" to the app's config (backup kept)
#   desktop.sh remove   takes it out again
# Quit and reopen the Claude app afterwards. The Code tab needs none of this:
# open the folder ~/calder-demo there and it works as in the terminal.
set -euo pipefail
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
CFG="$HOME/Library/Application Support/Claude/claude_desktop_config.json"
[ -f "$CFG" ] || { echo "Claude desktop config not found: $CFG"; exit 1; }
cp "$CFG" "$CFG.bak-calder"
"$REPO/python/.venv/bin/python" - "$CFG" "${1:-add}" "$REPO/python/.venv/bin/registry" "$HOME/calder-demo" "$HOME/calder.duckdb" <<'PY'
import json, sys
cfg, action, reg, demo, db = sys.argv[1:6]
d = json.load(open(cfg))
servers = d.setdefault("mcpServers", {})
if action == "add":
    servers["company-metrics"] = {"command": reg, "args": ["--config", demo, "serve", "--mcp", "--query", "--db", db]}
    print("Added company-metrics. Quit and reopen Claude.")
else:
    servers.pop("company-metrics", None)
    print("Removed company-metrics. Quit and reopen Claude.")
json.dump(d, open(cfg, "w"), indent=2)
PY
