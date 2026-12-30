#!/bin/bash
# Put the demo registry back to a known state.
#   reset.sh base     68 approved objects, Quarter Coverage v1.2.0 -> 90% (start of demo)
#   reset.sh change   + FIN-CR-031 drafted, Quarter Coverage v1.3.0 -> 88% (fallback if the live step misbehaves)
#   reset.sh cr       hand over the change request: copies FIN-CR-031 into ~/calder-demo/sources/
# The engine and the UI reload on their own; no restart needed.
set -euo pipefail
KIT="$(cd "$(dirname "$0")" && pwd)"
DEMO="$HOME/calder-demo"
STATE="${1:-base}"
[ -d "$DEMO/.git" ] || { echo "No demo registry. Run demo/semiconductor/setup.sh first"; exit 1; }
cd "$DEMO"

if [ "$STATE" = "cr" ]; then
  cp "$KIT/build-step/FIN-CR-031-backlog-on-quality-hold.md" sources/
  echo "Change request in place: ~/calder-demo/sources/FIN-CR-031-backlog-on-quality-hold.md"
  exit 0
fi

git rev-parse -q --verify "demo-$STATE" >/dev/null || { echo "Unknown state '$STATE' (use base | change | cr)"; exit 1; }
git checkout -qf main
git reset -q --hard "demo-$STATE"
git clean -qfd
for b in $(git for-each-ref --format='%(refname:short)' refs/heads | grep -v '^main$'); do
  git branch -qD "$b"
done
rm -rf dist .smartbots
echo "~/calder-demo is at demo-$STATE ($(find domains -name '*.yaml' | wc -l | tr -d ' ') objects)"
