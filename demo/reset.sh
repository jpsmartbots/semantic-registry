#!/bin/bash
# Reset the demo registry between runs.
#   demo/reset.sh start  -> empty scaffold (rehearse the capture acts)
#   demo/reset.sh full   -> all 67 governed objects (rehearse govern/serve acts)
# Also clears generated artifacts (profiles, dist, logs) and re-seeds nothing in
# Databricks — run `node demo/seed.mjs` separately if you want fresh warehouse data.
set -euo pipefail
DEMO="$HOME/supplychain-demo"
STATE="${1:-full}"
[ -d "$DEMO/.git" ] || { echo "No demo registry — run demo/setup-registry.sh first"; exit 1; }

cd "$DEMO"
git checkout -q main
git reset -q --hard "demo-$STATE" 2>/dev/null || { echo "Unknown state '$STATE' (use start|full)"; exit 1; }
git clean -qfd
rm -rf profiles dist .smartbots
git checkout -q "demo-$STATE" -- . 2>/dev/null || true
echo "~/supplychain-demo reset to demo-$STATE ($(ls domains/supply_chain/*/*.yaml 2>/dev/null | wc -l | tr -d ' ') objects)"
