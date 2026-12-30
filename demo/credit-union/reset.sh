#!/bin/bash
# Put the demo registry back to a known state.
#   reset.sh base   58 governed objects, SOP-LND-007 not ingested (start of demo)
#   reset.sh full   + the 10 draft objects from SOP-LND-007 (fallback if the live build misbehaves)
#   reset.sh sop    hand over the new SOP: copies SOP-LND-007 into ~/aldermoor-demo/sops/
# The engine and the UI reload on their own; no restart needed.
set -euo pipefail
KIT="$(cd "$(dirname "$0")" && pwd)"
DEMO="$HOME/aldermoor-demo"
STATE="${1:-base}"
[ -d "$DEMO/.git" ] || { echo "No demo registry. Run demo/credit-union/setup.sh first"; exit 1; }
cd "$DEMO"

if [ "$STATE" = "sop" ]; then
  cp "$KIT/build-step/SOP-LND-007-indirect-lending-membership.md" sops/
  echo "New SOP in place: ~/aldermoor-demo/sops/SOP-LND-007-indirect-lending-membership.md"
  exit 0
fi

git rev-parse -q --verify "demo-$STATE" >/dev/null || { echo "Unknown state '$STATE' (use base | full | sop)"; exit 1; }
git checkout -qf main
git reset -q --hard "demo-$STATE"
git clean -qfd
for b in $(git for-each-ref --format='%(refname:short)' refs/heads | grep -v '^main$'); do
  git branch -qD "$b"
done
rm -rf dist .smartbots
echo "~/aldermoor-demo is at demo-$STATE ($(find domains -name '*.yaml' | wc -l | tr -d ' ') objects)"
