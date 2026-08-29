#!/bin/bash
# One-time setup of the demo registry at ~/supplychain-demo.
# Creates TWO git tags you can jump between with reset.sh:
#   demo-start : empty scaffold (for the live-capture acts)
#   demo-full  : all 67 governed objects loaded (for the govern/serve acts)
set -euo pipefail
KIT="$(cd "$(dirname "$0")" && pwd)"
DEMO="$HOME/supplychain-demo"

if [ -d "$DEMO" ]; then
  echo "~/supplychain-demo already exists. Remove it first: rm -rf ~/supplychain-demo"
  exit 1
fi

echo "==> Scaffolding registry"
(cd "$HOME" && create-smartbots-registry supplychain-demo --org "NovaCare" >/dev/null)
cd "$DEMO"

# declare the domain + databricks connection (host/warehouse are not secrets)
python3 - "$DEMO" <<'EOF'
import sys, re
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

git init -q && git add -A && git commit -qm "demo scaffold (empty registry)" && git branch -M main
git tag demo-start

echo "==> Loading governed content (67 objects)"
cp -r "$KIT/registry-content/supply_chain" domains/
git add -A && git commit -qm "governed supply-chain semantics (67 objects)"
git tag demo-full

registry validate || true
echo ""
echo "Ready: ~/supplychain-demo (on demo-full)."
echo "  Jump states:   demo/reset.sh start | full"
echo "  Register MCP (from inside ~/supplychain-demo):"
echo "    claude mcp add sc-demo --env DATABRICKS_TOKEN=<PAT> -- registry serve --mcp --query --config \"\$HOME/supplychain-demo\""
