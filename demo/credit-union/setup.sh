#!/bin/bash
# One-time setup of the member-profiling demo. Everything is local:
#   ~/aldermoor.duckdb   synthetic warehouse (schema acu, attached as workspace.acu)
#   ~/aldermoor-demo     the context registry (local git, two tagged states)
#       demo-base : 58 governed objects from six SOPs (where the demo starts)
#       demo-full : + 10 draft objects from SOP-LND-007 (fallback for the live build)
# Re-run on demo day (after `rm -rf ~/aldermoor-demo`) so date windows line up.
set -euo pipefail
KIT="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$KIT/../.." && pwd)"
BIN="$REPO/python/.venv/bin"
DEMO="$HOME/aldermoor-demo"
DB="$HOME/aldermoor.duckdb"

if [ ! -x "$BIN/registry" ]; then
  echo "==> Installing the registry (python/.venv)"
  (cd "$REPO/python" && uv sync --all-extras >/dev/null)
fi
if [ -d "$DEMO" ]; then
  echo "~/aldermoor-demo already exists. Remove it first: rm -rf ~/aldermoor-demo"
  exit 1
fi

echo "==> Building the warehouse  ($DB)"
rm -f "$DB"
"$BIN/python" "$KIT/seed.py" "$DB" | tail -1

echo "==> Scaffolding the registry ($DEMO)"
(cd "$HOME" && "$BIN/registry" init aldermoor-demo --org "Aldermoor Credit Union" >/dev/null)
cd "$DEMO"
rm -rf transcripts package.json .github
mkdir -p sops profiles .claude
cp "$KIT"/sops/*.md sops/
cp "$KIT/claude/CLAUDE.md" CLAUDE.md
cp "$KIT/claude/settings.json" .claude/settings.json
mkdir -p .claude/skills/member-profile-report
cp "$KIT/claude/member-profile-report/SKILL.md" .claude/skills/member-profile-report/

echo "==> Profiling the warehouse"
"$BIN/registry" profile duckdb --db "$DB" --from acu >/dev/null

echo "==> Loading governed content"
"$BIN/python" - "$DEMO" <<'PY'
import sys
p = f"{sys.argv[1]}/registry.config.yaml"
s = open(p).read()
open(p, "w").write(s.replace("domains: []", "domains:\n  - membership"))
PY
cp -r "$KIT/registry-content/membership" domains/
git init -q && git add -A
git -c user.name="Demo" -c user.email="demo@example.com" commit -qm "Governed member semantics from SOP-MBR-001..004, SOP-DIG-001 and SOP-LND-003" && git branch -M main
git tag demo-base

cp "$KIT/build-step/SOP-LND-007-indirect-lending-membership.md" sops/
cp -r "$KIT/build-step/prebaked/domains/membership/." domains/membership/
git add -A
git -c user.name="Demo" -c user.email="demo@example.com" commit -qm "Draft indirect-lending semantics from SOP-LND-007"
git tag demo-full
git reset -q --hard demo-base

"$BIN/registry" validate | tail -1

if command -v claude >/dev/null 2>&1; then
  echo "==> Connecting Claude Code to the engine (MCP server 'member-registry', this folder only)"
  claude mcp remove --scope local member-registry >/dev/null 2>&1 || true
  claude mcp add --scope local member-registry -- "$BIN/registry" --config "$DEMO" serve --mcp --query --db "$DB" >/dev/null
fi

echo ""
echo "Ready. Registry: ~/aldermoor-demo (demo-base)   Warehouse: ~/aldermoor.duckdb"
echo "  Today's numbers:   demo/credit-union/numbers.sh"
echo "  Registry UI:       demo/credit-union/ui.sh        (http://localhost:4000)"
echo "  Claude:            cd ~/aldermoor-demo && claude"
echo "  Reset:             demo/credit-union/reset.sh base | full"
