#!/bin/bash
# reset.sh start   the sources are known, no reconciliation rules (before the build)
# reset.sh full    the rules built from SOP-FIN-012 are in place
# The engine reloads on its own; no restart needed.
set -euo pipefail
DEMO="$HOME/recon-demo"
STATE="${1:-full}"
[ -d "$DEMO/.git" ] || { echo "No demo registry. Run demo/reconciliation/setup.sh first"; exit 1; }
cd "$DEMO"
git rev-parse -q --verify "demo-$STATE" >/dev/null || { echo "Unknown state '$STATE' (use start | full)"; exit 1; }
git checkout -qf main
git reset -q --hard "demo-$STATE"
git clean -qfd
for b in $(git for-each-ref --format='%(refname:short)' refs/heads | grep -v '^main$'); do git branch -qD "$b"; done
rm -rf dist
echo "~/recon-demo is at demo-$STATE ($(find domains -name '*.yaml' | wc -l | tr -d ' ') objects)"
