#!/bin/bash
# Wake the Databricks SQL warehouse and wait until it's RUNNING.
# A stopped/serverless warehouse is the #1 cause of "the demo query failed".
# Usage: DATABRICKS_TOKEN=... demo/warehouse-up.sh   (token also read from the
# sc-demo MCP registration if not exported)
set -uo pipefail
HOST="${DATABRICKS_HOST:-dbc-c7e22f04-312e.cloud.databricks.com}"
WH="${DATABRICKS_WAREHOUSE_ID:-04f7740ea2578bec}"
TOKEN="${DATABRICKS_TOKEN:-$(python3 -c "import json,os;print(json.load(open(os.path.expanduser('~/.claude.json')))['mcpServers'].get('sc-demo',{}).get('env',{}).get('DATABRICKS_TOKEN',''))" 2>/dev/null)}"
[ -n "$TOKEN" ] || { echo "no DATABRICKS_TOKEN (export it, or register the sc-demo MCP server)"; exit 1; }

state() {
  curl -s -H "Authorization: Bearer $TOKEN" "https://$HOST/api/2.0/sql/warehouses/$WH" \
    | python3 -c "import sys,json;print(json.load(sys.stdin).get('state','UNKNOWN'))" 2>/dev/null
}

ST=$(state)
if [ "$ST" = "RUNNING" ]; then echo "warehouse already RUNNING"; exit 0; fi
echo "warehouse is $ST — starting (takes ~1-3 min on serverless)…"
curl -s -X POST -H "Authorization: Bearer $TOKEN" "https://$HOST/api/2.0/sql/warehouses/$WH/start" >/dev/null
for i in $(seq 1 40); do
  sleep 10
  ST=$(state)
  printf "  [%02d] %s\n" "$i" "$ST"
  [ "$ST" = "RUNNING" ] && { echo "warehouse RUNNING"; exit 0; }
done
echo "timed out waiting for the warehouse — check the Databricks SQL Warehouses page"
exit 1
