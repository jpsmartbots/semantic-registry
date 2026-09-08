# Demo Runbook — follow this top to bottom

Two parts:
- **Part A — Setup** (once per laptop, ~15 min). Skip if `demo/preflight.sh` is all green.
- **Part B — Run the demo** (every time, 15–20 min).

Everything runs in a Terminal on macOS. Copy-paste each block in order.
Where you see `<...>`, substitute your own value.

---

# Part A — Setup (once per laptop)

## A1. Install the prerequisites

You need **Node 20+**, **pnpm**, **git**, and **Claude Code**.
Check what you already have:

```bash
node --version; pnpm --version; git --version; claude --version
```

Install anything that's missing:

```bash
brew install node git
npm install -g pnpm
npm install -g @anthropic-ai/claude-code
```

## A2. Get the framework and build it

```bash
git clone https://github.com/jpsmartbots/semantic-registry.git ~/semantic-registry
cd ~/semantic-registry
pnpm install
pnpm build
```

## A3. Put the `registry` command on your PATH

```bash
cd ~/semantic-registry/packages/cli && npm link && cd ~/semantic-registry
```

```bash
cd ~/semantic-registry/packages/create-registry && npm link && cd ~/semantic-registry
```

Check it worked (should print a version):

```bash
registry --version
```

## A4. Get your Databricks details

From your Databricks workspace, collect three things:

| What | Where to find it |
|---|---|
| **Host** | The browser URL, e.g. `dbc-xxxx.cloud.databricks.com` (no `https://`) |
| **Warehouse ID** | SQL Warehouses → your warehouse → *Connection details* → last part of the HTTP path |
| **Token (PAT)** | Top-right avatar → Settings → Developer → Access tokens → **Generate new token** |

Put them in your shell for this setup session:

```bash
export DATABRICKS_HOST=<your-host>
export DATABRICKS_WAREHOUSE_ID=<your-warehouse-id>
export DATABRICKS_TOKEN=<your-token>
```

> If your host/warehouse differ from the defaults, also edit the two values near
> the top of `demo/setup-registry.sh`, `demo/preflight.sh`, and
> `demo/warehouse-up.sh`.

## A5. Wake the warehouse and load the demo data

```bash
demo/warehouse-up.sh
```

```bash
node demo/seed.mjs
```

This creates `workspace.norvale_scm` (9 tables + 1 Metric View) and prints four
numbers. **They must read exactly 8400 / 4900 / 900 / 3700000.** If they don't,
stop — something's wrong with the connection, not the demo.

## A6. Create the demo registry

```bash
demo/setup-registry.sh
```

Creates `~/norvale-demo` (a local git folder — **no GitHub repo is created**)
with two saved states you'll switch between: `demo-start` (empty) and
`demo-full` (62 governed objects).

## A7. Connect the registry to Claude

```bash
claude mcp add --scope user sc-demo --env DATABRICKS_TOKEN=$DATABRICKS_TOKEN -- registry serve --mcp --query --config "$HOME/norvale-demo"
```

Confirm it says **✔ Connected**:

```bash
claude mcp list
```

## A8. Confirm everything is ready

```bash
demo/preflight.sh
```

Aim for **ALL CLEAR**. Each ✗ line tells you exactly what to fix.

---

# Part B — Run the demo

## B0. Ten minutes before you present

```bash
cd ~/semantic-registry && demo/reset.sh full && demo/preflight.sh
```

Open two Terminal tabs (one to type in, one spare) and make the font big.

---

## B1. Tell the story — 2 min, no typing

> "Norvale Components makes power modules and connectors for automotive and
> aerospace OEMs. Six weeks ago, sales confirmed an order against a dashboard
> showing **8,400 units** of part PM-840 in Dallas. The real shippable number was
> **4,900** — the rest was in quarantine, on quality hold, or had expired date
> codes. Line-down at the customer, air freight, penalties.
>
> Nothing was broken. Every system was right. They just meant different things by
> the word *available*. The post-mortem line was: **the model isn't the problem —
> we never wrote down what our words mean.**"

---

## B2. Capture meaning from people — 3 min

```bash
demo/reset.sh start && cd ~/norvale-demo && registry ls
```

Say: *"Empty. The registry knows nothing yet."* Then:

```bash
claude
```

Paste this prompt:

> Draft context objects from transcripts/supply-chain.txt into the supply_chain
> domain — entities, terms with counter-examples, AND relationship objects
> (rel.*) connecting the entities, each with a relation: block (subject/object
> entity ids, cardinality, directed) and a KG kind.

While it works, show the transcript on screen. When it finishes, press
**Ctrl+C** to leave Claude, then:

```bash
registry show term.available_inventory
```

Say: *"Look at counter-examples — what's **excluded**. That's the part no schema
ever captures. And provenance quotes the actual workshop."*

> Running long? Just say *"that's one slice, live — here's the finished layer"*
> and move to B3, which resets anyway.

---

## B3. Capture meaning from the warehouse — 3 min

```bash
cd ~/semantic-registry && demo/reset.sh full && cd ~/norvale-demo
```

```bash
export DATABRICKS_TOKEN=<your-token>
```

```bash
registry import databricks --from workspace.norvale_scm
```

Say: *"That pulled in the Metric Views data engineering had already built — we
honor their work, we don't replace it."*

```bash
registry profile databricks --from workspace.norvale_scm
```

```bash
grep -A9 '"cause"' profiles/workspace.norvale_scm.json | head -12
```

Say: *"A deterministic scan — no LLM. It found the vocabularies inside the
columns. Those six cause codes are **exactly** the words the planners used in the
workshop. Meaning from people and meaning from data just reconciled."*

---

## B4. Govern it — 2 min

```bash
registry validate
```

```bash
registry ui
```

Open **http://localhost:4000** → click the **Graph** icon in the left rail.
Point out: part is the hub; colors are knowledge layers; click an *authority*
edge like **Qualified At**. Then click any object to show the editable inspector
and the **Propose changes** button.

Say: *"Edits go to a branch and a PR — git is the governance engine. Nothing
reaches main without review."*

Press **Ctrl+C** to stop the UI before the next step.

---

## B5. Ask the agent — 4 min ⭐ the payoff

```bash
claude
```

Ask these four, in order:

**1.** `What does available inventory mean?`

**2.** `A planner logged the cause as "resin allocation" — what's the canonical value?`
→ should answer `material_shortage`

**3.** `How many PM-840 can we ship to the automotive customer from Dallas?`
→ should answer **4,900**. If it gives only one number, follow up with:
`And what would a naive on-hand SUM say?` → **8,400**

> **This is the moment.** Say: *"8,400 versus 4,900. A text-to-SQL bot gives you
> the first one. The governed answer excludes quarantine, quality hold, and
> expired date codes — because the company **decided** that, in a rule, with an
> owner and a version."*

**4.** `Generate this week's Monday Supply Review as a PowerPoint.`
→ builds a 6-slide deck on your Desktop.

Leave Claude (**Ctrl+C**) and show the receipt:

```bash
tail -3 ~/norvale-demo/.smartbots/serve-query-log.jsonl
```

Say: *"Every query it ran, and the registry objects each number came from. Not
text-to-SQL — **meaning-to-SQL**, with an audit trail."*

---

## B6. Close — 1 min

> "The same registry publishes to Databricks Genie, Claude, Neo4j, and Glean —
> one meaning, every platform. It lives in git, so you own it, version it, and
> review it. **Rent retrieval. Author meaning. Own governance.**"

---

# If something breaks

| What you see | Do this |
|---|---|
| Any query fails / returns nothing | `demo/warehouse-up.sh` — the warehouse falls asleep when idle |
| Numbers are wrong | `node demo/seed.mjs` (safe to re-run any time) |
| Claude says "execution disabled" | The MCP server was registered without `--query` — redo **A7** |
| `/mcp` shows sc-demo failed | `claude mcp list`; if it says *conflicting scopes*, run `claude mcp remove sc-demo -s local`, then restart `claude` |
| `registry: command not found` | Redo **A3** |
| Port 4000 in use | `registry ui --port 4010` |
| Live capture (B2) is slow | Skip it — go to B3, which resets to the finished registry |

**Rule of thumb:** almost every failure is fixed by
`demo/warehouse-up.sh` then `demo/preflight.sh`.

# Numbers to memorize

**8,400** naive → **4,900** governed (900 of it date-code restricted) ·
**$3.7M** open revenue exposure · **62** governed objects.
