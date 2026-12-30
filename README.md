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

## The idea in one picture

```mermaid
flowchart LR
    subgraph capture["1 · Capture meaning"]
        M["Manual authoring<br/>registry new"]
        T["Transcripts & workshops<br/>semantic-authoring skill"]
        W["Warehouse structure & values<br/>registry profile → profiles/*.json<br/>semantic-discovery skill"]
        I["Existing platform artifacts<br/>registry import"]
    end

    subgraph govern["2 · Govern in git (your private registry)"]
        Y["Typed YAML objects<br/>terms · metrics · entities · relationships · rules<br/>value sets · counter-examples · provenance"]
        KG["Knowledge graph<br/>entities + relationships, layered by kind<br/>registry ui"]
        GOV["Governance<br/>draft → PR review → approved<br/>validate · plan blast radius · CODEOWNERS"]
        Y --> KG
        Y --> GOV
    end

    subgraph consume["3 · Publish everywhere (deterministic adapters)"]
        D["Databricks<br/>Metric Views + Genie instructions"]
        C["Claude / MCP<br/>context blocks + ontology tool"]
        N["Neo4j<br/>graph schema"]
        G["Glean<br/>glossary + search docs"]
        A["Any agent — live<br/>registry serve · MCP + REST"]
    end

    M --> Y
    T --> Y
    W --> Y
    I --> Y
    GOV -- "registry publish" --> D
    GOV -- "registry publish" --> C
    GOV -- "registry publish" --> N
    GOV -- "registry publish" --> G
    GOV -- "registry serve" --> A
```

Meaning is **captured** from wherever it lives (people, documents, the warehouse
itself), **governed** as versioned YAML in a git repo you own, and **compiled**
into every platform's native artifact — the same definition everywhere, with a
review gate in the middle.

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

> **Want to see the whole lifecycle live?** The [`demo/`](demo/RUNBOOK.md) kit is a
> rehearsable end-to-end demo that runs **fully on your laptop** (local DuckDB
> data, no cloud account) or against a real Databricks warehouse — workshop
> transcript, 62 governed objects, reset scripts, and a step-by-step runbook.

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
   ratifies via PR review (and can browse or edit everything in the authoring UI).
3. **Profile the warehouse** — `registry profile databricks --from <catalog.schema>`
   deterministically scans tables, columns, comments, and (safely) the **distinct
   values** in low-cardinality columns into `profiles/<…>.json`, classifying each
   column as a key / dimension / measure. Claude then reads that report and drafts
   entities, terms (with **value sets** — controlled vocabularies + aliases), and
   relationships. The scan is LLM-free/CI-safe; Claude does the interpretation.
   For a **guided, resumable, whole-schema** session — run `claude` in the registry
   and invoke the bundled [`semantic-discovery` skill](templates/default/.claude/skills/semantic-discovery/SKILL.md),
   which walks the profile phase by phase (entities → the knowledge graph →
   terms/value sets → business rules → consolidate), asking only where it's
   uncertain and tracking coverage in a ledger so nothing is missed.
4. **Standalone extractor** *(roadmap)* — `registry import transcript` with a
   pluggable model provider, for the no-Cowork / on-prem case. Shares the same
   procedure and output contract as the skill.

Every captured draft carries `status: draft` and `provenance`, and flows through
the same validation and governance as a hand-authored object.

## Authoring UI

`registry ui` launches a local, git-backed **authoring UI** over the registry —
browse and **edit** objects in a tabbed inspector (Definition · Value set ·
Relations · Metadata · Source), with smart search, bulk status actions, and a
"+ New object" flow. Editing preserves governance: changes are written to your
**working tree as drafts**, and a **"Propose changes"** action commits them to a
**feature branch** (never `main`) and optionally pushes — so PR review + CI
(`registry validate`, `CODEOWNERS`) stay the approval gate. Pass `--read-only`
for the classic browse-only viewer.

Need **more than one attempt at the context** — competing ontologies, a v2
redesign, an experiment you might discard? Attempts are just **git branches**: the
**attempt switcher** (top of the object list) creates/switches branches, Propose
commits to the current attempt, and PR review merges the winner (or you discard the
branch). Domains remain the permanent, CODEOWNERS-owned subject areas; separate
repos give hard isolation for independent business units.

```bash
registry ui                # authoring UI at http://localhost:4000
registry ui --read-only    # browse-only (no editing)
```

## Serve to agents — `registry serve` (MCP + REST)

Publishing bakes artifacts *into* platforms; **serving** lets **any agent** consume
the registry **live, on demand** — at initialization and mid-conversation. The
server is a **deterministic query engine over an in-memory index** of the registry
snapshot: no LLM in the serving path, so an agent asking "what does
`active_employee` mean?" gets the *one governed answer*, not a similarity guess.
(Research consistently shows this is the highest-leverage accuracy lever for
LLM-over-data: supplying an authored semantic layer improves answer accuracy by
[+17–23 points](https://arxiv.org/abs/2604.25149) and up to
[~3×](https://arxiv.org/html/2405.11706v1) versus raw schemas.)

```bash
registry serve                 # REST on http://127.0.0.1:7000 (this machine only)
registry serve --mcp           # the same tools as an MCP server on stdio

# Attach to Claude Code / Claude Desktop (any MCP-capable agent works):
claude mcp add semantic-registry -- registry serve --mcp

# Expose it to other machines — require a bearer token, like Redis `requirepass`:
REGISTRY_TOKEN=<long-random-secret> registry serve --host 0.0.0.0
```

Think `redis-server`: the engine is a long-running in-memory index; each lookup is
a hash-map hit or a bounded graph walk (sub-millisecond on localhost). It **reloads
itself** when a registry file changes on disk (a merge, a pull, a save), and refuses
a reload that would serve a broken registry — the last good snapshot stays live.
Every response carries the `registry_version` that answered. `--no-watch` turns
auto-reload off; `POST /api/reload` forces one.

### Programmatic use (build time + run time)

The same package is a library. `Registry` writes governed objects at build time
(the same YAML `registry new` creates — still reviewed in git); `ContextClient`
is the runtime client for a running server:

```js
import { Registry, ContextClient } from "@smartbots/registry";

// build time — e.g. in a CI step or a setup script
const reg = Registry.init("./acme-registry", { org: "Acme", domain: "hr" });
reg.add({
  type: "business_term", name: "active_employee", domain: "hr",
  definition: "An employee on active payroll as of the reporting date.",
  synonyms: ["headcount"], counter_examples: ["Contractors", "Interns"],
});
const { ok, problems } = reg.validate();

// run time — from an agent, a job, anything
const ctx = new ContextClient({ url: "http://127.0.0.1:7000", token: process.env.REGISTRY_TOKEN });
const def = await ctx.define("headcount");             // governed definition, never a guess
const v   = await ctx.resolveValue("employment type", "permanent"); // -> full_time
const hit = await ctx.search("employee", { types: ["business_term"] });
```

`reg.serve({ port, host, token })` starts the engine in-process when you don't want
a separate `registry serve`.

### The tools (same over MCP and REST)

| Tool | Input | Returns |
|---|---|---|
| `bootstrap` | `domains?`, `agent_id?`, `hot_terms?` | the agent's **context pack**: scoped ontology (entities + relationship edges), the most-referenced governed terms in full (with value sets), and an index of everything else it can ask about |
| `define` | `term` (id, label, or synonym) | the governed record: definition, **counter-examples**, synonyms, value set, owner/status/version, bindings, references. Ambiguity returns **candidates, never a guess** |
| `resolve_value` | `field`, `value` | canonical value via the governed vocabulary (`"North Virginia"` → `us-east-1`), with `matched_via: value\|label\|alias` |
| `neighborhood` | `entity`, `depth?`, `kinds?` | the knowledge-graph subgraph around an entity + the terms/metrics/rules attached to it |
| `metric` | `metric` | governed definition + physical binding (measure expr, view, dimensions) |
| `search` | `query`, `types?` | ranked lexical matches over labels/synonyms/ids/definitions (candidate generator for `define`) |
| `manifest` | — | org, domains, object counts, snapshot version, tool list |

REST mirrors the tools at `POST /api/tools/<name>` (JSON body), plus
`GET /api/manifest`, `GET /healthz`, and `POST /api/reload` (hot-swap the snapshot
after a publish/merge).

### How a query finds the right context

Retrieval here is **entity linking against a small, named, governed corpus** — not
vector similarity over chunks. The agent's LLM decomposes the user's question into
concept mentions (the only probabilistic step); each mention then resolves
**deterministically**: exact id → label/synonym lexicon → fuzzy candidates
(returned for disambiguation, never silently picked). Literals normalize through
value-set aliases; graph closure pulls the surrounding meaning (the rule that
defines "late", the entity it hangs off, the join path, the metric's expression);
assembly ranks by centrality and status under the agent's budget.

Every response carries a **versioned envelope** — `registry_version` (a snapshot
fingerprint), org, and the resolved scope — so an agent can pin the exact meaning
it was certified against. **Scoping**: pass `domains`, or an `agent_id` that
resolves to an `agent_contract` object (scope = its domain + the domains of what it
references). **Feedback loop**: every miss (unknown term, unresolvable value, empty
search) is appended to `.smartbots/serve-feedback.jsonl` — the exact meanings your
agents needed but the registry lacks, ready to feed the next discovery pass.

Agents **read** meaning; they never write it. The only path into the registry
remains authoring + PR review.

### Optional: close the loop with `--query` (meaning → SQL → number)

By default the server is a **pure context plane** — it explains meaning but never
touches a database. Start it with `--query` to also mount a **read-only SQL
execution tool** against the connected Databricks warehouse, so an agent can
answer "what's the average transaction value?" end-to-end: resolve the metric →
take its governed `binding` (view + measure expr) → construct SQL **from the
binding, never from memory** → execute → answer with the number *and* the
definition/version it was computed under.

```bash
registry serve --mcp --query      # context + execution
registry serve --mcp              # context only (default) — the query tool doesn't exist
```

Guardrails: single `SELECT`/`WITH` statements only (write/DDL rejected), enforced
row cap (default 100, max 1000), and every execution is audit-logged to
`.smartbots/serve-query-log.jsonl` **with the registry object ids the SQL was
derived from** — a trail of which meaning produced which number. The execution
leg reads the same connection as the adapters (`registry connect databricks` +
`DATABRICKS_TOKEN` in the server's environment). Keeping it a flag keeps the
separation clean: run context-only servers for most agents, and a `--query`
instance only where end-to-end answering is wanted.

The bundled **`governed-query` skill** (in `.claude/skills/`) teaches Claude the
discipline: resolve the concept first, SQL only from bindings, literals through
`resolve_value`, always cite status/version — and if a concept isn't governed,
say so instead of inventing it (the miss lands in the feedback log).

## Getting started

A hands-on tour. **Scenario:** you're the HR data team. You'll define what
*active employee* means, model a small org graph, publish it to your platforms,
and browse it — all governed in git.

### 0. Get the `registry` command

`@smartbots/registry` is a **private** npm package: one install, one `registry`
command, one library. You'll be sent a read-only access token; set it once, then
install like any package:

```bash
npm config set //registry.npmjs.org/:_authToken=<your-token>
npm install -g @smartbots/registry
registry --help                              # commands + a quick-start footer
```

Working on this repo instead? Build it and link the bundle onto your PATH:

```bash
pnpm install && pnpm build
cd packages/registry && npm link && cd ../..   # now `registry` works anywhere
```

### 1. See a working registry (2-minute tour)

The repo ships a complete example at `examples/org-hr`. `cd` in so the CLI
auto-discovers it (it walks up for `registry.config.yaml`, like git):

```bash
cd examples/org-hr

registry doctor        # ✓ config, adapters, references
registry ls            # the objects: terms, metrics, entities, relationships, a view
registry show term.active_employee     # definition, counter-examples, who depends on it
registry validate      # ✓ all objects valid
registry plan          # everything is "new" on a fresh registry
registry publish       # compile artifacts into dist/ (Claude, Databricks, Neo4j, Glean)
registry ui            # open http://localhost:4000 — browse + the ontology Graph tab
```

Look at what `publish` generated — the same meaning, many platforms:

```bash
cat dist/databricks/hr/genie_instructions.md   # Genie join instructions (by KG layer)
cat dist/claude/hr.context.md                  # Claude context block + ontology
cat dist/glean/hr.glossary.md                  # governed glossary for search
cat dist/neo4j/schema.cypher                   # graph schema constraints
```

### 2. Build your own from scratch

Scaffold a private registry with **`registry init`** — it creates the folder and
lays down everything: `registry.config.yaml` + `adapters.config.yaml`, `domains/`,
`tests/`, and `.claude/skills/` (the `semantic-authoring` + `semantic-discovery`
skills). Don't hand-roll the folder with `mkdir` — you'd lose the skills and
config the scaffolder provides.

```bash
cd ~
registry init acme-registry --org "Acme" --domain hr   # creates the whole tree
cd acme-registry
pnpm install        # installs the framework (pins @smartbots/*)
git init -q         # your registry is its own private repo

# The template starts with no domains — declare one before authoring in it:
#   edit registry.config.yaml →  domains: [hr]
registry doctor     # config + adapters health
```

Author a **term** — the governed definition of a business concept:

```bash
registry new term active_employee --domain hr
#   → creates domains/hr/terms/active_employee.yaml with TODO placeholders
```

Open that file and fill it in — the definition and the **counter-examples**
(what's *excluded*) are the load-bearing parts:

```yaml
id: term.active_employee
type: business_term
label: Active Employee
definition: A full-time or part-time employee whose HRMS status is active. Approved LOA counts.
domain: hr
owner: HR Data Office
version: 0.1.0
effective_date: "2026-07-19"
status: draft
counter_examples:
  - Contractors are excluded
  - Terminated / suspended employees are not active
```

Check it and see it in the graph-of-dependencies:

```bash
registry validate      # ✓ 1 object valid  (a draft with no owner just warns)
registry show term.active_employee
```

### 3. Model a knowledge graph

Entities are nodes; relationships are edges. Add two entities and an edge:

```bash
registry new entity employee   --domain hr
registry new entity department  --domain hr
registry new relationship member_of --domain hr
```

Edit `domains/hr/relationships/member_of.yaml` — fill the `relation:` block and the
KG layer (`kind`):

```yaml
type: relationship
label: Member Of
kind: factual        # temporal | factual | process | authority | decision | risk
relation:
  subject: entity.employee    # employee …
  object: entity.department   # … is a member of a department
  cardinality: many_to_one
```

```bash
registry validate      # errors if an edge points at a missing entity
registry ui            # Graph tab → nodes colored by KG layer, click to inspect
```

### 4. Publish it

```bash
registry publish                       # runs every enabled adapter → dist/
cat dist/claude/hr.context.md          # your definitions + ontology, ready for an agent
```

Paste `dist/databricks/hr/genie_instructions.md` into a Genie space, the glossary
into Glean, and so on — one governed source, projected everywhere.

### 5. Capture from a conversation with Claude (instead of a form)

Authoring by hand doesn't scale — most meaning is tribal knowledge in meetings.
The bundled `semantic-authoring` skill lets **Claude** extract entities *and*
relationships from a document/transcript, tag each with its KG layer, and write
governed **draft** objects. (Deterministic core stays LLM-free; Claude is an
optional accelerator.)

1. Drop the source in `transcripts/` (a meeting transcript, notes, a spec):

   ```bash
   mkdir -p transcripts
   cp ~/Downloads/2026-07-19-supply-chain.md transcripts/
   ```

2. Open **Claude Cowork / Code** *in this folder* (the skill auto-loads from
   `.claude/skills/`), and prompt:

   > Draft context objects from `transcripts/2026-07-19-supply-chain.md`. Draft any
   > entities the conversation implies, then the **relationships** between them (with
   > a `relation:` block — subject, object, cardinality). Tag every entity and
   > relationship with a **kind** (KG layer: temporal / factual / process / authority
   > / decision / risk). Everything `status: draft` with a `provenance` quote. Then
   > run `registry validate`. Don't publish.

3. Claude reads the document, writes the draft YAML (entities + relationships +
   layers + provenance), and validates. Review the diff, then:

   ```bash
   registry ls            # the new draft objects
   registry ui            # Graph tab → the captured graph, dashed = draft, by layer
   ```

If `registry` isn't found in Claude's shell, tell it to use the command directly
(it's on your PATH); the skill drives the same CLI you use. Full detail:
[Capturing meaning](#capturing-meaning-ingestion).

### 6. Link a live platform — Databricks

Connect with a **Personal Access Token** to import existing Metric Views and deploy
back. The token stays in your environment (never in the repo).

```bash
# From Databricks: Settings → Developer → Access tokens (PAT with SQL warehouse + UC access);
# and SQL Warehouses → your warehouse → Connection details → the warehouse id.
export DATABRICKS_HOST=dbc-xxxx.cloud.databricks.com
export DATABRICKS_TOKEN=dapi...

# Save the (non-secret) connection to adapters.config.yaml; token is read from the env.
# With the token set, connect runs a live SELECT 1 and prints "✓ connectivity ok".
registry connect databricks --host "$DATABRICKS_HOST" --warehouse <warehouse-id>
registry doctor            # config + adapters health

# Import existing Metric Views as governed drafts (one metric_view + a metric per measure):
registry import databricks --from main.hr

# Discover semantics from raw tables (no Metric Views needed): scan structure +
# low-cardinality column VALUES into a deterministic report (LLM-free/CI-safe)...
registry profile databricks --from main.hr           # → profiles/main.hr.json
# ...then run `claude` in the registry and say "run semantic discovery" — the
# bundled semantic-discovery skill walks the profile phase by phase (entities →
# knowledge graph → terms/value sets → business rules), asking where it's unsure
# and drafting governed YAML. Resumable via a coverage ledger; never publishes.

# Edit/govern in the registry, then deploy back — safely, to a sandbox schema:
registry deploy --target databricks --into sandbox.registry_demo --dry-run   # review the DDL
registry deploy --target databricks --into sandbox.registry_demo             # apply
```

Neo4j is the same shape: `export NEO4J_HOST/NEO4J_USER/NEO4J_PASSWORD`, then
`registry connect neo4j --host … --database neo4j`, `registry deploy --target neo4j`.

### Other useful commands

```bash
registry plan                                # blast radius of pending changes
registry rename-domain hr people             # move a whole domain (updates refs + config)
registry show <id>                           # one object + its dependents
registry --help                              # all commands + a quick-start footer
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
pnpm build       # build all packages (incl. the publishable bundle in packages/registry)
pnpm test        # unit + adapter + CLI integration tests
```

Only **`packages/registry`** is published. It bundles `cli`, `core`, `serve`, the
adapters and the UI server into one `dist/index.js` (CLI) + `dist/lib.js`
(library), and ships the scaffold template; the other packages are `private`
workspace internals. Release: bump the version in `packages/registry/package.json`,
then `cd packages/registry && pnpm publish` (the `prepack` hook builds it;
`publishConfig.access` is `restricted`).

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
