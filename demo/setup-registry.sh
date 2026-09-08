#!/bin/bash
# One-time setup of the demo registry at ~/norvale-demo (LOCAL git only — no
# remote, no GitHub repo, nothing to collide with across repeated demos) plus the
# local DuckDB demo database at ~/norvale.duckdb (no Databricks account needed).
# Creates TWO git tags you jump between with reset.sh:
#   demo-start : empty scaffold (for the live-capture acts)
#   demo-full  : all governed objects loaded (for the govern/serve acts)
set -euo pipefail
KIT="$(cd "$(dirname "$0")" && pwd)"
DEMO="$HOME/norvale-demo"

if [ -d "$DEMO" ]; then
  echo "~/norvale-demo already exists. Remove it first: rm -rf ~/norvale-demo"
  exit 1
fi

echo "==> Scaffolding registry"
(cd "$HOME" && create-smartbots-registry norvale-demo --org "Norvale Components" >/dev/null)
cd "$DEMO"

python3 - "$DEMO" <<'EOF'
import sys
root = sys.argv[1]
p = f"{root}/registry.config.yaml"
s = open(p).read()
open(p, "w").write(s.replace("domains: []", "domains: [supply_chain]"))
p = f"{root}/adapters.config.yaml"
s = open(p).read()
s = s.replace("  databricks:\n    enabled: true\n    options: {}",
              "  databricks:\n    enabled: true\n    options:\n      host: dbc-c7e22f04-312e.cloud.databricks.com\n      warehouse_id: 04f7740ea2578bec")
open(p, "w").write(s)
EOF

cp "$KIT/transcripts/supply-chain.txt" transcripts/

# demo-specific skills (weekly-supply-review PPT, etc.)
if [ -d "$KIT/skills" ]; then
  for sk in "$KIT/skills"/*/; do
    mkdir -p ".claude/skills/$(basename "$sk")"
    cp "$sk/SKILL.md" ".claude/skills/$(basename "$sk")/SKILL.md"
  done
fi

git init -q && git add -A && git commit -qm "demo scaffold (empty registry)" && git branch -M main
git tag demo-start

echo "==> Loading governed content"
cp -r "$KIT/registry-content/supply_chain" domains/
git add -A && git commit -qm "governed supply-chain semantics (Norvale Components)"
git tag demo-full

registry validate || true

echo "==> Building the local demo database (no Databricks needed)"
node "$KIT/seed-duckdb.mjs" "$HOME/norvale.duckdb" | tail -1

echo ""
echo "Ready: ~/norvale-demo (on demo-full, local git only) + ~/norvale.duckdb"
echo "  Jump states:   demo/reset.sh start | full"
echo "  Register MCP (local mode, no token needed):"
echo "    claude mcp add --scope user sc-demo -- registry serve --mcp --query --db \"\$HOME/norvale.duckdb\" --config \"\$HOME/norvale-demo\""
