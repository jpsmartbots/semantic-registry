#!/bin/bash
# Reset the demo registry between runs. No repos are created or deleted — one
# local folder, two tagged states:
#   demo/reset.sh start  -> empty scaffold (rehearse the capture acts)
#   demo/reset.sh full   -> all governed objects (rehearse govern/serve acts)
# Cleans: generated artifacts (profiles/, dist/, .smartbots/ logs), untracked
# files, and every branch except main (Propose/attempt branches from prior runs).
# Warehouse data is separate — `node demo/seed.mjs` re-seeds it when wanted.
set -euo pipefail
DEMO="$HOME/norvale-demo"
STATE="${1:-full}"
[ -d "$DEMO/.git" ] || { echo "No demo registry — run demo/setup-registry.sh first"; exit 1; }

cd "$DEMO"
git checkout -qf main
git reset -q --hard "demo-$STATE" 2>/dev/null || { echo "Unknown state '$STATE' (use start|full)"; exit 1; }
git clean -qfd
# prune demo-created branches (attempt/*, edit/*, discover/*, ...)
for b in $(git for-each-ref --format='%(refname:short)' refs/heads | grep -v '^main$'); do
  git branch -qD "$b"
done
rm -rf profiles dist .smartbots
echo "~/norvale-demo reset to demo-$STATE ($(find domains -name '*.yaml' 2>/dev/null | wc -l | tr -d ' ') objects, branches pruned)"
echo "Reminder: start 'claude' AFTER resetting — the MCP server reads the disk per session."
echo "(Demo data at ~/norvale.duckdb is untouched; rebuild with: node demo/seed-duckdb.mjs)"
