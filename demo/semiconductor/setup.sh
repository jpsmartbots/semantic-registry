#!/bin/bash
# One-time setup of the semiconductor demo. Everything is local:
#   ~/calder.duckdb   synthetic warehouse (schema scm, attached as workspace.scm)
#   ~/calder-demo     the semantic registry (local git, two tagged states)
#       demo-base   : 68 approved objects. Quarter Coverage v1.2.0 -> 90% (where the demo starts)
#       demo-change : + change request FIN-CR-031 drafted. Quarter Coverage v1.3.0 -> 88% (fallback for the live step)
# Re-run on demo day (after `rm -rf ~/calder-demo`) so "this week" and "last 7 days" line up.
set -euo pipefail
KIT="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$KIT/../.." && pwd)"
BIN="$REPO/python/.venv/bin"
DEMO="$HOME/calder-demo"
DB="$HOME/calder.duckdb"
GIT=(git -c user.name="Demo" -c user.email="demo@example.com")

if [ ! -x "$BIN/registry" ]; then
  echo "==> Installing the registry (python/.venv)"
  (cd "$REPO/python" && uv sync --all-extras >/dev/null)
fi
if [ -d "$DEMO" ]; then
  echo "~/calder-demo already exists. Remove it first: rm -rf ~/calder-demo"
  exit 1
fi

echo "==> Building the warehouse  ($DB)"
rm -f "$DB"
"$BIN/python" "$KIT/seed.py" "$DB" | tail -1

echo "==> Scaffolding the registry ($DEMO)"
(cd "$HOME" && "$BIN/registry" init calder-demo --org "Calder Ridge Semiconductor" >/dev/null)
cd "$DEMO"
rm -rf transcripts package.json .github
mkdir -p sources profiles .claude out
cp "$KIT"/sources/*.md sources/
cp "$KIT/claude/CLAUDE.md" CLAUDE.md
cp "$KIT/claude/settings.json" .claude/settings.json
printf 'out/\n' >> .gitignore

echo "==> Scanning the warehouse"
"$BIN/registry" profile duckdb --db "$DB" --from scm >/dev/null

echo "==> Loading governed content"
"$BIN/python" "$KIT/build_content.py" base "$DEMO" | tail -1
git init -q && git add -A
"${GIT[@]}" commit -qm "Governed semantics for supply chain, finance and quality" && git branch -M main
git tag demo-base

cp "$KIT/build-step/FIN-CR-031-backlog-on-quality-hold.md" sources/
"$BIN/python" "$KIT/build_content.py" change "$DEMO" | tail -1
git add -A
"${GIT[@]}" commit -qm "Draft: FIN-CR-031 backlog on quality hold (Quarter Coverage v1.3.0)"
git tag demo-change
git reset -q --hard demo-base

"$BIN/registry" validate | tail -1

if command -v claude >/dev/null 2>&1; then
  echo "==> Connecting Claude Code to the engine (MCP server 'company-metrics', this folder only)"
  claude mcp remove --scope local company-metrics >/dev/null 2>&1 || true
  claude mcp add --scope local company-metrics -- "$BIN/registry" --config "$DEMO" serve --mcp --query --db "$DB" >/dev/null
fi

echo ""
echo "Ready. Registry: ~/calder-demo (demo-base)   Warehouse: ~/calder.duckdb"
echo "  Today's numbers:   demo/semiconductor/numbers.sh"
echo "  Daily email:       demo/semiconductor/email.sh"
echo "  Registry UI:       demo/semiconductor/ui.sh        (http://localhost:4000)"
echo "  Claude:            cd ~/calder-demo && claude"
echo "  Reset:             demo/semiconductor/reset.sh base | change"
