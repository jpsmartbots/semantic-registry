# SmartBots Semantic Context Registry

A **git-native, meaning-as-code** framework for owning and governing your
enterprise semantic layer.

Enterprises shouldn't let each AI platform *infer* what their business terms
mean — inferred meaning drifts, can't be governed, and can't be migrated between
runtimes. Institutional facts ("an active employee excludes contractors") are
*decided*, not discovered, so they must be **authored and owned**. This framework
lets an organization author those definitions once, govern them with git, and
**publish** them to every platform (Databricks/Genie, Claude/MCP, Glean, BI) via
typed adapters.

> Rent retrieval. Author meaning. Own governance.

## Two repos

- **This repo** is the open-source *framework* (engine + CLI + adapters +
  scaffolder). You install it; you don't put your semantics here.
- **Your org's registry** is a separate private repo, scaffolded from a template,
  that holds *your* definitions and pins this framework as a dependency.

```bash
npx create-smartbots-registry my-org-semantics
cd my-org-semantics && pnpm install
registry doctor
```

## Packages

| Package | What it is |
|---|---|
| [`@smartbots/registry-core`](packages/core) | Schema, validation, dependency graph, plan engine |
| [`@smartbots/registry-cli`](packages/cli) | The `registry` CLI (`new`/`ls`/`show`/`validate`/`test`/`plan`/`publish`/`doctor`) |
| [`@smartbots/adapter-claude`](packages/adapter-claude) | Publishes to Claude context blocks + MCP tool specs |
| [`@smartbots/adapter-databricks`](packages/adapter-databricks) | Publishes to Databricks Metric Views + Genie instructions |
| [`@smartbots/adapter-neo4j`](packages/adapter-neo4j) | Publishes the ontology to a Neo4j graph schema (constraints) |
| [`@smartbots/adapter-glean`](packages/adapter-glean) | Publishes a governed glossary + Glean indexing documents for search |
| [`@smartbots/registry-ui`](packages/registry-ui) | Git-backed authoring UI for business stewards (`registry ui`) |
| [`create-smartbots-registry`](packages/create-registry) | Scaffolds a new org registry |

## The model

- **Author** typed, versioned YAML objects (terms, metrics, entities, rules)
  under `domains/<domain>/`, each with an owner and **counter-examples** (what's
  *excluded* — the load-bearing distinction).
- **Govern** with git primitives: `CODEOWNERS` routes each domain to its steward;
  a major version bump is a breaking change; `registry plan` shows the downstream
  blast radius before merge; `registry validate` blocks a changed definition that
  wasn't re-versioned.
- **Publish** with adapters — one registry change compiles into every platform's
  artifact. No manual per-platform editing, no silent drift.

## Capturing meaning (ingestion)

Authoring objects by hand doesn't scale — most meaning is tribal knowledge that
lives in conversations, not forms. There are three ingestion paths, and the
framework core stays LLM-free (the intelligence is external and optional):

1. **Manual** — `registry new` (or `registry import`) on the terminal. Always available.
2. **Claude-assisted** — a bundled [`semantic-authoring` skill](templates/default/.claude/skills/semantic-authoring/SKILL.md)
   that teaches Claude (in Claude Cowork, Claude Code, or the Agent SDK) this repo,
   the `registry` CLI, and how to turn a workshop transcript into **draft** objects:
   drop a recording/notes in `transcripts/`, then ask Claude to "draft objects from
   this transcript". It extracts terms, hunts for counter-examples/constraints,
   records **provenance** (source + quote), dedups against existing objects, runs
   `registry validate`/`plan`, and opens a PR — it never publishes. A steward then
   ratifies via PR review (and can browse everything in the read-only UI).
3. **Standalone extractor** *(roadmap)* — `registry import transcript` with a
   pluggable model provider, for the no-Cowork / on-prem case. Shares the same
   procedure and output contract as the skill.

Every captured draft carries `status: draft` and `provenance`, and flows through
the same validation and governance as a hand-authored object.

## Read-only UI

`registry ui` launches a local, **read-only** viewer over the registry — browse
objects, definitions, counter-examples, bindings (source/joins/dimensions/measures),
dependencies, and validation status. It never writes: all changes happen on the
terminal (`registry new` / `import` / `rename-domain`, edit YAML, git).

```bash
registry ui                # serves http://localhost:4000 over the current registry
```

## Managing the registry from the terminal

```bash
registry new metric revenue --domain sales   # scaffold an object
registry rename-domain jp_smartbots_ai sales # move a whole domain
registry validate                            # schema, references, version discipline
registry plan                                # blast radius of pending changes
```

## Try it on the example

```bash
pnpm install && pnpm build
node packages/cli/dist/index.js validate --config examples/org-hr
node packages/cli/dist/index.js plan     --config examples/org-hr
node packages/cli/dist/index.js publish  --config examples/org-hr
node packages/cli/dist/index.js test     --config examples/org-hr
```

## Adapters: how meaning becomes platform artifacts

Publishing compiles each object into platform-native artifacts. The compile step
is pure, deterministic code (no LLM) — it runs in CI on every publish.

An object's meaning (definition, counter-examples, synonyms) always flows into
descriptive artifacts. To produce a *deployable, executable* artifact, add an
optional `binding` — the implementation a data engineer supplies:

```yaml
id: metric.headcount
type: metric
definition: Count of active employees, point-in-time; LOA included, contractors excluded.
binding:
  databricks:
    source: workspace.hr.fct_headcount
    filter: "is_active = true OR on_approved_loa = true"
    measure: "COUNT(DISTINCT employee_id)"
    dimensions:
      - { name: Department, expr: department }
```

The **Databricks adapter** then emits:
- `metric_views/<name>.yaml` — a deployable Unity Catalog **Metric View**
  (`version: 0.1`, source, filter, dimensions, measures) for every metric with a
  binding;
- `genie_instructions.md` — NL definitions, scope rules, and synonyms for the
  Genie Space, cross-referencing the Metric Views.

A metric without a binding still contributes to the Genie instructions; it just
isn't compiled to a deployable view. Business stewards own the meaning; engineers
add the binding — both live in one versioned object, and changing a `measure`
expression requires a version bump like any other semantic change.

## Databricks round-trip (import + live deploy)

Beyond emitting files, the Databricks connector can read existing Metric Views
into the registry and deploy them back — over the SQL Statement Execution API
(host + PAT + SQL warehouse, no native deps).

```bash
export DATABRICKS_HOST=dbc-xxxx.cloud.databricks.com
export DATABRICKS_TOKEN=dapi...
registry connect databricks --host "$DATABRICKS_HOST" --warehouse <warehouse-id>

# import existing Metric Views as draft metric objects (with bindings + provenance)
registry import databricks --from main.hr

# edit in the UI / YAML, bump the version, then re-deploy — safely, to a sandbox:
registry deploy --into sandbox.registry_demo --dry-run   # prints the DDL
registry deploy --into sandbox.registry_demo             # CREATE OR REPLACE the views
```

`deploy` requires an explicit `--into <catalog.schema>` so you never overwrite the
source views by accident. Imported objects come in as `status: draft` with
`provenance: databricks:<schema>`, so they flow through the same review/governance
as anything else. File emission (`registry publish`) is unchanged — deploy is an
additional, separate step.

### One view → a container + per-measure metrics

A Databricks Metric View bundles many measures, but the registry keeps **one
governed meaning per object**. So import *explodes* a view into:

- one `metric_view` object — the shared `source`, `joins`, and `dimensions`;
- one `metric` object per measure — each with its own definition, owner, and
  synonyms, referencing the view via `binding.databricks.view`.

That way "Total Revenue" and "Unique Customers" are each individually owned,
searchable, and referenceable. `deploy`/`publish` reassemble a `metric_view` plus
its member metrics back into a single Metric View — lossless, including joins and
per-measure `display_name`/`format`.

## Knowledge graph (ontology)

The registry owns the enterprise **ontology** — governed `entity` objects (nodes)
plus first-class `relationship` objects (edges). Each relationship is versioned,
owned, and carries the same definition + counter-examples discipline as any object:

```yaml
id: rel.reports_to
type: relationship
definition: The direct-manager reporting line per the HRMS.
counter_examples:
  - Not dotted-line / matrix reporting
relation:
  subject: entity.employee
  object: entity.employee
  cardinality: many_to_one
```

Entities and relationships also carry a **KG layer** (`kind`) — the *nature* of the
knowledge: `temporal · factual · process · authority · decision · risk` (an
extensible default vocabulary; unknown values just warn). It's the sort of judgment
a Claude skill assigns during capture, and it becomes governed context an agent can
filter and reason over.

The registry holds the **schema/ontology only** — entity and relationship *types*,
their cardinality/constraints, and layer. The instance data (the actual nodes and
edges) lives in the graph platform. `registry ui` → the **Graph** tab renders the
ontology as a force-directed graph, colored by KG layer, with per-layer filter chips
and click-to-inspect; draft nodes/edges show dashed.

### Consuming the graph

One governed ontology is projected into each platform's native mechanism — the
same source, so everyone agrees on what an entity means and how it joins:

- **Databricks Genie** — relationships become a "how entities relate & join"
  section in the generated Genie instructions, **grouped by KG layer**, each with
  the predicate, cardinality, a one-line gloss, and a physical join hint
  (`table.from_key = table.to_key` when the entities/relationship carry table + key
  bindings, else `table ↔ table`).
- **Neo4j** — `registry deploy --target neo4j` (or `publish`) emits the graph
  *schema*: a uniqueness constraint per entity label + the canonical
  `(:Subject)-[:REL]->(:Object)` patterns. `registry import neo4j` reads an existing
  graph's labels/relationships back into draft objects. Instance data stays in Neo4j.
- **Claude / MCP** — the Claude context block gains an Ontology section (entities,
  and relationships grouped by KG layer), and the MCP spec gains an `ontology_query`
  tool so an agent can fetch an entity's definition + its relationships for graph
  reasoning.
- **Glean** — the whole registry is published as a governed **glossary**
  (`<domain>.glossary.md`) plus **Glean indexing documents** (`<domain>.glean.json` —
  one document per object with governance `customProperties`), so enterprise search
  and Glean Assistant ground answers in the owned definitions. (Live push to Glean's
  Indexing API is on the roadmap.)

## Development

```bash
pnpm install
pnpm build       # build all packages
pnpm test        # unit + adapter + CLI integration tests
```

## Roadmap (deliberately deferred)

- Hosted deployment + SSO for the authoring UI, and **opening a GitHub PR on save**
  (v0 does a local commit/push)
- **Standalone LLM extractor** (`registry import transcript`) with a pluggable
  provider — the no-Cowork / on-prem ingestion path
- **Live push to Glean** — POST the indexing documents to Glean's Indexing API
- Generating metric-view `joins:` from relationship join-keys; a runtime resolver
  behind the `ontology_query` MCP tool; Neo4j instance-data loading
- `registry import` from existing Genie instructions / skill prompts / BI models
- Feedback-loop ingestion and LLM-based golden evaluation

## License

MIT
