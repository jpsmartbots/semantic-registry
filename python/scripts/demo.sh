#!/usr/bin/env bash
# End-to-end demo of smartbots-registry, installed from the private GitLab package registry.
#
#   GITLAB_DEPLOY_USER=<user> GITLAB_DEPLOY_TOKEN=<token> ./demo.sh   # fresh demo in ~/registry-demo
#   DEMO_DIR=/tmp/x GITLAB_DEPLOY_USER=... GITLAB_DEPLOY_TOKEN=... ./demo.sh   # elsewhere
#
# What it shows, in order:
#   1. install        pip install from GitLab into a throwaway venv
#   2. author         registry init / new, plus the Python `Registry` API (entities, relationship, value set, metric view)
#   3. govern         validate, ls, show, plan, publish (platform artifacts + manifest), version discipline
#   4. serve          the context engine with a bearer token (+ optional DuckDB query tool)
#   5. consume        ContextClient: bootstrap, define, ambiguity, resolve_value, neighborhood, metric, search, query
#   6. live reload    edit a YAML -> served within a second; a broken save is refused, last snapshot stays live
#   7. MCP + UI       the same tools over MCP stdio; the authoring UI answers on http://localhost:4000
set -euo pipefail

: "${GITLAB_DEPLOY_USER:?set GITLAB_DEPLOY_USER to the deploy token username}"
: "${GITLAB_DEPLOY_TOKEN:?set GITLAB_DEPLOY_TOKEN to a read-only deploy token}"
DEMO_DIR="${DEMO_DIR:-$HOME/registry-demo}"
PORT="${PORT:-7000}"
UI_PORT="${UI_PORT:-4000}"
TOKEN="demo-secret"

step() { printf '\n\033[1;36m== %s\033[0m\n' "$*"; }
cleanup() { [ -n "${SERVE_PID:-}" ] && kill "$SERVE_PID" 2>/dev/null || true; [ -n "${UI_PID:-}" ] && kill "$UI_PID" 2>/dev/null || true; }
trap cleanup EXIT

step "1. Install smartbots-registry from the private index into $DEMO_DIR/venv"
rm -rf "$DEMO_DIR"; mkdir -p "$DEMO_DIR"; cd "$DEMO_DIR"
python3 -m venv venv
venv/bin/pip install --quiet --upgrade pip
venv/bin/pip install --quiet "smartbots-registry[duckdb]" --extra-index-url "https://${GITLAB_DEPLOY_USER}:${GITLAB_DEPLOY_TOKEN}@gitlab.com/api/v4/projects/89213184/packages/pypi/simple"
export PATH="$DEMO_DIR/venv/bin:$PATH"
echo "registry $(registry --version) installed (no Node.js involved)"

step "2a. Create a registry and scaffold a term from the CLI"
registry init acme-registry --org "Acme Corp" --domain hr
cd acme-registry
registry new term active_employee --domain hr
sed -i.bak -e 's|^definition: .*|definition: A full-time or part-time employee whose HRMS status is active as of the reporting date. Employees on approved leave are counted; contractors are excluded.|' \
           -e 's|^owner: .*|owner: HR Data Office|' \
           -e 's|^synonyms: \[\]|synonyms: [active headcount, active FTE]|' \
           -e 's|^  - TODO.*|  - Contractors are excluded|' \
           domains/hr/terms/active_employee.yaml && rm domains/hr/terms/active_employee.yaml.bak
cat domains/hr/terms/active_employee.yaml

step "2b. Author the rest programmatically with the Registry API (what a setup script or CI step would do)"
python - <<'PY'
from smartbots_registry import Registry
reg = Registry.open(".")
reg.add(type="entity", name="employee", domain="hr", kind="factual", owner="HR Data Office", status="approved", version="1.0.0",
        definition="A person with an employment relationship to the company, recorded in the HRMS.",
        synonyms=["staff member"], counter_examples=["Contractors are NOT employees"],
        source_mappings=[{"platform": "databricks", "ref": "workspace.hr.dim_employee"}])
reg.add(type="entity", name="department", domain="hr", kind="factual", owner="HR Data Office", status="approved", version="1.0.0",
        definition="An organizational unit employees belong to, as recorded in the HRMS.", synonyms=["org unit", "team"])
reg.add(type="relationship", name="member_of", domain="hr", kind="factual", owner="HR Data Office", status="approved", version="1.0.0",
        definition="The department an employee belongs to. Exactly one at a time.",
        relation={"subject": "entity.employee", "object": "entity.department", "cardinality": "many_to_one"})
reg.add(type="business_term", name="employment_type", domain="hr", owner="HR Data Office", status="approved", version="1.0.0",
        definition="The nature of an employee's engagement, as recorded in the HRMS.", synonyms=["worker type"],
        values=[{"value": "full_time", "label": "Full-time", "aliases": ["FT", "permanent"]},
                {"value": "part_time", "label": "Part-time", "aliases": ["PT"]}])
reg.add(type="metric_view", name="workforce", domain="hr", owner="HR Data Office", status="approved", version="1.0.0",
        definition="The workforce Metric View over the HR headcount fact.", references=["term.active_employee"],
        binding={"databricks": {"source": "workspace.hr.fct_headcount", "dimensions": [{"name": "Department", "expr": "department"}]}})
reg.add(type="metric", name="headcount", domain="hr", owner="HR Data Office", status="approved", version="1.0.0",
        definition="The count of active employees as of the reporting date. Point-in-time, not an average.",
        synonyms=["active headcount"], entities=["employee"], references=["term.active_employee"], target_platforms=["databricks", "claude"],
        binding={"databricks": {"view": "view.workforce", "measure": {"name": "headcount", "expr": "COUNT(DISTINCT employee_id)"}}})
r = reg.validate(); print("validate ok:", r.ok, "| problems:", [(p["severity"], p["code"]) for p in r.problems])
PY

step "3. Govern: validate, list, inspect, plan, publish"
registry validate
registry ls
registry show term.active_employee
registry plan
registry publish
echo; echo "artifacts:"; find dist -type f | sort
echo; echo "-- version discipline: change a definition without bumping the version"
sed -i.bak 's|whose HRMS status is active|whose HRMS status is ACTIVE|' domains/hr/terms/active_employee.yaml
registry validate || echo "(exit code $? = content error, as intended)"
mv domains/hr/terms/active_employee.yaml.bak domains/hr/terms/active_employee.yaml

step "4. Serve the context engine (bearer token, auto-reload, local DuckDB for the optional query tool)"
python - <<'PY'
import duckdb
c = duckdb.connect("warehouse.duckdb")
c.execute("CREATE SCHEMA IF NOT EXISTS hr")
c.execute("CREATE OR REPLACE TABLE hr.fct_headcount AS SELECT * FROM (VALUES (1,'Sales',true),(2,'Sales',true),(3,'Eng',true),(4,'Eng',false)) t(employee_id, department, is_active)")
c.close()
PY
registry serve --port "$PORT" --token "$TOKEN" --query --db warehouse.duckdb &
SERVE_PID=$!
for _ in $(seq 1 50); do curl -sf "localhost:$PORT/healthz" >/dev/null && break; sleep 0.1; done
echo; curl -s "localhost:$PORT/healthz"; echo
echo "without a token:"; curl -s -o /dev/null -w "HTTP %{http_code}\n" -X POST "localhost:$PORT/api/tools/define" -H 'content-type: application/json' -d '{"term":"headcount"}'

step "5. Consume from an agent / program with ContextClient"
REGISTRY_URL="http://127.0.0.1:$PORT" REGISTRY_TOKEN="$TOKEN" python - <<'PY'
import json, os
from smartbots_registry import ContextClient, ContextServerError
c = ContextClient(url=os.environ["REGISTRY_URL"], token=os.environ["REGISTRY_TOKEN"])
def show(title, r): print(f"\n# {title}\n" + json.dumps(r, indent=2, ensure_ascii=False)[:900])
b = c.bootstrap()["result"]
print("bootstrap -> entities:", [n["id"] for n in b["ontology"]["nodes"]], "| edges:", [e["id"] for e in b["ontology"]["edges"]], "| index:", len(b["index"]), "objects")
d = c.define("active FTE")["result"]
print("define('active FTE') -> matched_via", d["matched_via"], "|", d["object"]["id"], "| excludes:", d["object"]["counter_examples"])
a = c.define("active headcount")["result"]
print("define('active headcount') -> ambiguous:", a["ambiguous"], "| candidates:", [x["id"] for x in a["candidates"]], " (never a guess)")
m = c.define("totally unknown concept")["result"]
print("define(miss) -> found:", m["found"], "| suggestions:", [s["id"] for s in m["suggestions"]], " (logged to .smartbots/serve-feedback.jsonl)")
print("resolve_value('employment type','FT') ->", c.resolve_value("employment type", "FT")["result"])
n = c.neighborhood("employee")["result"]
print("neighborhood('employee') -> nodes:", [x["id"] for x in n["nodes"]], "| edges:", [e["id"] for e in n["edges"]], "| attached:", [x["id"] for x in n["attached"]])
mt = c.metric("headcount")["result"]["object"]
print("metric('headcount') -> binding:", mt["binding"]["databricks"])
print("search('employee') ->", [(r["id"], r["score"]) for r in c.search("employee")["result"]["results"]])
sql = "SELECT department, COUNT(DISTINCT employee_id) AS headcount FROM workspace.hr.fct_headcount WHERE is_active GROUP BY department ORDER BY department"
q = c.query(sql, derived_from=["metric.headcount", "view.workforce"])["result"]
print("query (SQL built from the governed binding) ->", q["columns"], q["rows"])
try:
    c.query("DROP TABLE hr.fct_headcount")
except ContextServerError as e:
    print("query('DROP TABLE ...') -> refused, HTTP", e.status, "(read-only by construction)")
env = c.define("headcount")
print("\nevery answer carries registry_version =", env["registry_version"], "org =", env["org"], "scope =", env["scope"])
print("\nLLM tool definitions available via ContextClient.tool_schemas('anthropic'|'openai'):", [t["name"] for t in ContextClient.tool_schemas()])
PY

step "6. Live reload: edit a definition, see it served; save broken YAML, see it refused"
BEFORE=$(curl -s "localhost:$PORT/healthz" | python -c 'import sys,json;print(json.load(sys.stdin)["registry_version"])')
sed -i.bak 's|^version: 0.1.0|version: 0.2.0|; s|contractors are excluded\.|contractors and interns are excluded.|' domains/hr/terms/active_employee.yaml
for _ in $(seq 1 50); do AFTER=$(curl -s "localhost:$PORT/healthz" | python -c 'import sys,json;print(json.load(sys.stdin)["registry_version"])'); [ "$AFTER" != "$BEFORE" ] && break; sleep 0.1; done
echo "snapshot $BEFORE -> $AFTER"
curl -s -H "Authorization: Bearer $TOKEN" -X POST "localhost:$PORT/api/tools/define" -H 'content-type: application/json' -d '{"term":"active_employee"}' | python -c 'import sys,json;o=json.load(sys.stdin)["result"]["object"];print("now serving v"+o["version"]+":", o["definition"])'
echo; echo "-- now a half-saved (broken) file:"
cp domains/hr/terms/active_employee.yaml /tmp/ae.good; echo 'id: [not: valid yaml' > domains/hr/terms/active_employee.yaml; sleep 1
curl -s -H "Authorization: Bearer $TOKEN" -X POST "localhost:$PORT/api/reload"; echo
curl -s -H "Authorization: Bearer $TOKEN" -X POST "localhost:$PORT/api/tools/define" -H 'content-type: application/json' -d '{"term":"active_employee"}' | python -c 'import sys,json;e=json.load(sys.stdin);print("still served from", e["registry_version"], "->", e["result"]["object"]["label"])'
cp /tmp/ae.good domains/hr/terms/active_employee.yaml; rm -f domains/hr/terms/active_employee.yaml.bak; sleep 1

step "7. The same tools over MCP (stdio), and the authoring UI"
python - <<'PY'
import asyncio, json, sys
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
async def go():
    async with stdio_client(StdioServerParameters(command="registry", args=["serve", "--mcp", "--no-watch"])) as (r, w):
        async with ClientSession(r, w) as s:
            await s.initialize()
            print("MCP tools:", [t.name for t in (await s.list_tools()).tools])
            res = json.loads((await s.call_tool("resolve_value", {"field": "worker type", "value": "permanent"})).content[0].text)
            print("MCP resolve_value('worker type','permanent') ->", res["result"])
asyncio.run(go())
PY
echo "attach to Claude Code with:  claude mcp add semantic-registry -- $DEMO_DIR/venv/bin/registry serve --mcp --config $DEMO_DIR/acme-registry"
registry ui --port "$UI_PORT" --no-open &
UI_PID=$!
for _ in $(seq 1 50); do curl -sf "localhost:$UI_PORT/api/schema" >/dev/null && break; sleep 0.1; done
echo "UI GET / -> HTTP $(curl -s -o /dev/null -w '%{http_code}' localhost:$UI_PORT/)   (open http://localhost:$UI_PORT to browse/edit; Ctrl+C here stops the demo)"

step "Done. Registry: $DEMO_DIR/acme-registry · engine: http://127.0.0.1:$PORT (token: $TOKEN) · UI: http://localhost:$UI_PORT"
echo "Press Enter to stop the servers and finish."
read -r _ || true
