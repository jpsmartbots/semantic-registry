# smartbots-registry (Python)

The SmartBots **Semantic Context Registry** as a single Python package: the
`registry` CLI, the context engine (REST + MCP), the authoring library and the
runtime client. No Node.js required.

Business terms, metrics, entities, relationships and rules are authored as YAML
under `domains/<domain>/<type>/*.yaml`, governed in git, and served to AI agents
by an in-memory, read-only engine — think `redis-server` for governed meaning.

## Install (private index)

The package is published to SmartBots' private GitLab package registry. You'll be
sent a read-only deploy token (a username and a token), then:

```bash
pip install smartbots-registry --extra-index-url https://<user>:<token>@gitlab.com/api/v4/projects/89213184/packages/pypi/simple
pip install "smartbots-registry[duckdb]" --extra-index-url https://<user>:<token>@gitlab.com/api/v4/projects/89213184/packages/pypi/simple   # + local DuckDB engine
```

To avoid repeating the URL, set it once:

```bash
pip config set global.extra-index-url https://<user>:<token>@gitlab.com/api/v4/projects/89213184/packages/pypi/simple
pip install smartbots-registry
```

With uv: `uv pip install smartbots-registry --extra-index-url <url>`.

## Create a registry and author

```bash
registry init acme-registry --domain hr
cd acme-registry
registry new term active_employee --domain hr   # scaffolds domains/hr/terms/active_employee.yaml
registry validate                               # schema, references, version discipline
registry plan                                   # diff vs the published manifest + blast radius
registry publish                                # platform artifacts into dist/ (claude, databricks, neo4j, glean)
registry ui                                     # authoring UI on http://localhost:4000
```

Global options (`--json`, `--domain`, `--target`, `--dry-run`, `--config <dir>`)
may appear anywhere on the command line. Exit codes: `0` ok, `1` content
(validation/test failures), `2` configuration, `3` connectivity.

## Serve meaning to agents

```bash
registry serve                                  # REST on http://127.0.0.1:7000, auto-reloads on file changes
registry serve --mcp                            # the same seven tools as an MCP server on stdio
REGISTRY_TOKEN=<secret> registry serve --host 0.0.0.0    # network-exposed, bearer-token protected
registry serve --query --db ./warehouse.duckdb  # + optional read-only SQL tool (DuckDB) or Databricks
claude mcp add semantic-registry -- registry serve --mcp
```

REST: `POST /api/tools/{bootstrap|define|resolve_value|neighborhood|metric|search|manifest}`,
`GET /api/manifest`, `GET /healthz`, `POST /api/reload` (refused with `409` when the
registry on disk has errors — the last good snapshot stays live). Every response
carries the `registry_version` fingerprint that answered.

## Programmatic use (build time + run time)

```python
from smartbots_registry import Registry, ContextClient

# build time — e.g. in a CI step or a setup script
reg = Registry.init("./acme-registry", org="Acme", domain="hr")
reg.add(
    type="business_term", name="active_employee", domain="hr",
    definition="An employee on active payroll as of the reporting date.",
    synonyms=["headcount"], counter_examples=["Contractors", "Interns"],
)
report = reg.validate()          # report.ok, report.problems

# run time — from an agent, a job, anything
ctx = ContextClient(url="http://127.0.0.1:7000", token=os.environ.get("REGISTRY_TOKEN"))
definition = ctx.define("headcount")                              # governed definition, never a guess
value = ctx.resolve_value("employment type", "permanent")         # -> full_time
hits = ctx.search("employee", types=["business_term"])
```

`reg.serve(port=7000, token=...)` starts the engine in-process when you don't want a
separate `registry serve`. `AsyncContextClient` offers the same methods for asyncio.

### Hand the tools to an LLM

```python
import anthropic
client = anthropic.Anthropic()
tools = ContextClient.tool_schemas()                 # Anthropic `tools` format
# tools = ContextClient.tool_schemas("openai")       # OpenAI function-calling format
msg = client.messages.create(model="claude-opus-5-5", max_tokens=1024, tools=tools,
                             messages=[{"role": "user", "content": "What counts as an active employee?"}])
for block in msg.content:
    if block.type == "tool_use":
        result = ctx.dispatch(block.name, block.input)   # runs the tool against the server
```

## Platforms

```bash
registry connect databricks --host <h> --warehouse <id>
registry profile databricks --from <catalog.schema>      # scan tables/columns/values → profiles/
registry import databricks --from <catalog.schema>       # import existing Metric Views as drafts
registry deploy --target databricks --into <sandbox.schema> --dry-run
registry connect neo4j --host <https host>; registry deploy --target neo4j --dry-run
```

Databricks is reached over the SQL Statement Execution REST API (no driver
needed). Secrets come from the environment (`DATABRICKS_TOKEN`, `NEO4J_USER`,
`NEO4J_PASSWORD`), never from config files.

## Notes

- The authoring UI (`registry ui`) serves **prebuilt static files** of the React app;
  they are copied into the wheel at build time (`smartbots_registry/ui_static`),
  together with the `registry init` template (`smartbots_registry/template`).
- This is a file-by-file port of the TypeScript implementation. A conformance
  test (`tests/conformance/test_parity.py`) runs both engines on `examples/org-hr`
  and asserts identical tool results.

## Development

```bash
cd python
uv sync --all-extras       # or: pip install -e ".[all]" pytest
uv run pytest              # conformance test skips when `node` or the Node bundle is missing
uv build                   # wheel + sdist into dist/
GITLAB_PUBLISH_USER=<user> GITLAB_PUBLISH_TOKEN=<token> ./scripts/publish.sh   # build + upload to GitLab (bump the version first)
```
