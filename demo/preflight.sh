#!/bin/bash
# Run 10 minutes before every demo. Checks everything that has ever failed live.
# Usage: DATABRICKS_TOKEN=... demo/preflight.sh   (token also read from the
# sc-demo MCP registration if not exported)
set -uo pipefail
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"; export REPO_ROOT   # works from any clone location
DEMO="$HOME/norvale-demo"
HOST="dbc-c7e22f04-312e.cloud.databricks.com"
WH="04f7740ea2578bec"
PASS=0; FAIL=0
ok()   { echo "  ✓ $1"; PASS=$((PASS+1)); }
bad()  { echo "  ✗ $1"; FAIL=$((FAIL+1)); }

echo "== Norvale demo preflight =="

command -v registry >/dev/null && ok "registry CLI on PATH ($(registry --version 2>/dev/null))" || bad "registry CLI missing (npm link in packages/cli)"

if [ -d "$DEMO/.git" ]; then
  cd "$DEMO"
  git rev-parse -q --verify demo-start >/dev/null && git rev-parse -q --verify demo-full >/dev/null \
    && ok "registry at ~/norvale-demo with demo-start + demo-full tags" \
    || bad "tags missing — re-run demo/setup-registry.sh"
  N=$(find domains -name '*.yaml' 2>/dev/null | wc -l | tr -d ' ')
  ok "current state: $N objects on branch $(git branch --show-current)"
  registry validate >/dev/null 2>&1 && ok "registry validate: no errors" || bad "registry validate has ERRORS — fix before demo"
else
  bad "~/norvale-demo missing — run demo/setup-registry.sh"
fi

if claude mcp list 2>/dev/null | grep -q "sc-demo.*norvale-demo.*Connected"; then
  ok "MCP sc-demo registered → ~/norvale-demo and connected"
elif claude mcp list 2>/dev/null | grep -q "sc-demo"; then
  bad "sc-demo registered but wrong path or not connected — check 'claude mcp list'"
else
  bad "sc-demo not registered — see demo/setup-registry.sh output"
fi
claude mcp list 2>/dev/null | grep -q "Conflicting scopes" && bad "MCP scope conflict — remove the stale entry (-s local)" || ok "no MCP scope conflicts"

TOKEN="${DATABRICKS_TOKEN:-$(python3 -c "import json,os;print(json.load(open(os.path.expanduser('~/.claude.json')))['mcpServers'].get('sc-demo',{}).get('env',{}).get('DATABRICKS_TOKEN',''))" 2>/dev/null)}"
MODE=$(python3 -c "import json,os;a=json.load(open(os.path.expanduser('~/.claude.json')))['mcpServers'].get('sc-demo',{}).get('args',[]);print('local' if '--db' in a else 'databricks')" 2>/dev/null)
DBFILE=$(python3 -c "import json,os;a=json.load(open(os.path.expanduser('~/.claude.json')))['mcpServers'].get('sc-demo',{}).get('args',[]);print(a[a.index('--db')+1] if '--db' in a else '')" 2>/dev/null)
if [ "$MODE" = "local" ]; then
  if [ -f "$DBFILE" ]; then
    R=$(DBFILE="$DBFILE" node - <<'EOF' 2>/dev/null
const { DuckDBInstance } = await import(process.env.REPO_ROOT + "/packages/serve/node_modules/@duckdb/node-api/lib/duckdb.js");
const inst = await DuckDBInstance.create(":memory:"); const c = await inst.connect();
await c.run(`ATTACH '${process.env.DBFILE}' AS workspace (READ_ONLY)`);
const one = async (q) => (await (await c.runAndReadAll(q)).getRowsJson())[0][0];
const naive = await one("SELECT SUM(quantity_units) FROM workspace.norvale_scm.inventory_lots WHERE part_id='PT-840' AND dc_id='DC-DAL'");
const gov = await one("SELECT SUM(quantity_units) FROM workspace.norvale_scm.inventory_lots WHERE part_id='PT-840' AND dc_id='DC-DAL' AND quality_status='released' AND date_code_expiry > current_date");
console.log(naive + "/" + gov);
EOF
)
    [ "$R" = "8400/4900" ] && ok "local mode: DuckDB at $DBFILE — twin numbers verify (8400 naive / 4900 governed)" \
      || bad "local DB numbers wrong (got '$R') — run: node demo/seed-duckdb.mjs"
  else
    bad "local mode but DB missing at $DBFILE — run: node demo/seed-duckdb.mjs"
  fi
elif [ -n "$TOKEN" ]; then
  R=$(DATABRICKS_HOST="$HOST" DATABRICKS_WAREHOUSE_ID="$WH" DATABRICKS_TOKEN="$TOKEN" node - <<'EOF' 2>/dev/null
const { DatabricksClient } = await import(process.env.REPO_ROOT + "/packages/adapter-databricks/dist/index.js");
const c = new DatabricksClient({ host: process.env.DATABRICKS_HOST, warehouseId: process.env.DATABRICKS_WAREHOUSE_ID, token: process.env.DATABRICKS_TOKEN });
const naive = await c.execute("SELECT SUM(quantity_units) FROM workspace.norvale_scm.inventory_lots WHERE part_id='PT-840' AND dc_id='DC-DAL'");
const gov = await c.execute("SELECT SUM(quantity_units) FROM workspace.norvale_scm.inventory_lots WHERE part_id='PT-840' AND dc_id='DC-DAL' AND quality_status='released' AND date_code_expiry > current_date()");
console.log(naive.rows[0][0] + "/" + gov.rows[0][0]);
EOF
)
  if [ "$R" = "8400/4900" ]; then
    ok "warehouse live: twin numbers verify (8400 naive / 4900 governed)"
  else
    echo "  … warehouse not answering — trying to wake it"
    if DATABRICKS_TOKEN="$TOKEN" "$(dirname "$0")/warehouse-up.sh" >/dev/null 2>&1; then
      R=$(DATABRICKS_HOST="$HOST" DATABRICKS_WAREHOUSE_ID="$WH" DATABRICKS_TOKEN="$TOKEN" node - <<'EOF' 2>/dev/null
const { DatabricksClient } = await import(process.env.REPO_ROOT + "/packages/adapter-databricks/dist/index.js");
const c = new DatabricksClient({ host: process.env.DATABRICKS_HOST, warehouseId: process.env.DATABRICKS_WAREHOUSE_ID, token: process.env.DATABRICKS_TOKEN });
const naive = await c.execute("SELECT SUM(quantity_units) FROM workspace.norvale_scm.inventory_lots WHERE part_id='PT-840' AND dc_id='DC-DAL'");
const gov = await c.execute("SELECT SUM(quantity_units) FROM workspace.norvale_scm.inventory_lots WHERE part_id='PT-840' AND dc_id='DC-DAL' AND quality_status='released' AND date_code_expiry > current_date()");
console.log(naive.rows[0][0] + "/" + gov.rows[0][0]);
EOF
)
    fi
    if [ "$R" = "8400/4900" ]; then
      ok "warehouse woken: twin numbers verify (8400 naive / 4900 governed)"
    else
      bad "warehouse still not answering (got '$R') — token expired, or run: node demo/seed.mjs"
    fi
  fi
else
  bad "databricks mode but no DATABRICKS_TOKEN — export it, or switch to local mode: see RUNBOOK A6"
fi

lsof -ti :4000 >/dev/null 2>&1 && bad "port 4000 busy — registry ui will fail (kill it or use --port 4010)" || ok "port 4000 free for registry ui"

echo ""
[ "$FAIL" -eq 0 ] && echo "ALL CLEAR ($PASS checks). Break a leg." || echo "$FAIL problem(s) — fix before going on stage."
exit $FAIL
