#!/bin/bash
# One-time setup of the reconciliation demo. Everything is local:
#   ~/recon-demo.duckdb   two feeds: 60 card settlements, 59 ledger entries (schema recon)
#   ~/recon-demo          the context registry (local git, two tagged states)
#       demo-start : the two sources are known; no reconciliation rules yet
#       demo-full  : + the rules built from SOP-FIN-012 (17 draft objects)
set -euo pipefail
KIT="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$KIT/../.." && pwd)"
BIN="$REPO/python/.venv/bin"
DEMO="$HOME/recon-demo"
DB="$HOME/recon-demo.duckdb"

[ -x "$BIN/registry" ] || (cd "$REPO/python" && uv sync --all-extras >/dev/null)
if [ -d "$DEMO" ]; then
  echo "~/recon-demo already exists. Remove it first: rm -rf ~/recon-demo"
  exit 1
fi

"$BIN/python" "$KIT/seed.py" "$DB"
(cd "$HOME" && "$BIN/registry" init recon-demo --org "Aldermoor Credit Union" >/dev/null)
cd "$DEMO"
rm -rf transcripts package.json .github
mkdir -p sops profiles .claude
cp "$KIT"/sops/*.md sops/
cp "$KIT/claude/CLAUDE.md" CLAUDE.md
cp "$KIT/claude/settings.json" .claude/settings.json
"$BIN/registry" profile duckdb --db "$DB" --from recon >/dev/null
"$BIN/python" - "$DEMO" <<'PY'
import sys
p = f"{sys.argv[1]}/registry.config.yaml"
s = open(p).read()
open(p, "w").write(s.replace("domains: []", "domains:\n  - reconciliation"))
PY
cp -r "$KIT/registry-content/reconciliation" domains/
git init -q && git add -A
git -c user.name="Demo" -c user.email="demo@example.com" commit -qm "Sources profiled: card settlements and general ledger" && git branch -M main
git tag demo-start
cp -r "$KIT/prebaked/domains/reconciliation/." domains/reconciliation/
git add -A
git -c user.name="Demo" -c user.email="demo@example.com" commit -qm "Reconciliation rules drafted from SOP-FIN-012"
git tag demo-full
"$BIN/registry" validate | tail -1

if command -v claude >/dev/null 2>&1; then
  claude mcp remove --scope local recon-registry >/dev/null 2>&1 || true
  claude mcp add --scope local recon-registry -- "$BIN/registry" --config "$DEMO" serve --mcp --query --db "$DB" >/dev/null
fi

echo ""
echo "Ready at demo-full. Registry: ~/recon-demo   Warehouse: ~/recon-demo.duckdb"
echo "  Engine:   demo/reconciliation/serve.sh           (http://127.0.0.1:7000, leave running)"
echo "  Run:      demo/reconciliation/run.sh --check     (no model call)"
echo "  Reset:    demo/reconciliation/reset.sh start | full"
