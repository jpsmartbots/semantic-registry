# Semantic Registry — End-to-End Demo Playbook

**The pitch in one line:** *AI platforms rent retrieval; meaning must be authored,
governed, and owned — and here is the whole lifecycle live: people → warehouse →
governed registry → knowledge graph → any agent, answering with numbers it can
prove.*

**The three moments that land** (build everything toward these):
1. **The twin numbers** — "how much NC-500-10 inventory do we have in Dallas?"
   Naive SQL says **8,400**. The governed answer is **4,900** — because the
   registry's *rule* excludes quarantined/held/expired stock. Same data, different
   truth. That gap is the product.
2. **The reconciliation** — the warehouse profile's `cause` column values match the
   vocabulary the planners used in the workshop transcript, canonically. Meaning
   from *people* and meaning from *data* meet in one governed object.
3. **The audit trail** — every number an agent produces is traceable to the
   definition and version it was computed under (`serve-query-log.jsonl`).

**Numbers to memorize:** 8,400 → 4,900 (of which 900 short-dated) · $3.7M open
revenue exposure · 76→67 objects · $19.94-style single-metric answers land in <30s.

---

## Assets in this kit (`demo/`)

| File | What |
|---|---|
| `setup.sql` / `seed.mjs` | Databricks schema `workspace.supply_chain_demo` — 9 tables, evergreen dates, idempotent |
| `transcripts/supply-chain.txt` | The workshop transcript (Sarah, Planning Director · Mike, Analyst — fictional, org "NovaCare") |
| `registry-content/supply_chain/` | 67 finished governed objects (15 entities, 16 relationships, ~24 terms, 8 rules, metrics, 1 agent contract) |
| `setup-registry.sh` | One-time: scaffolds `~/supplychain-demo` with git tags `demo-start` (empty) and `demo-full` (loaded) |
| `reset.sh start\|full` | Jump the registry to either state between runs |

## One-time setup (~10 min)

```bash
# 1. Seed the warehouse (idempotent — also your data-reset button)
export DATABRICKS_HOST=dbc-c7e22f04-312e.cloud.databricks.com
export DATABRICKS_WAREHOUSE_ID=04f7740ea2578bec
export DATABRICKS_TOKEN=<PAT>
node demo/seed.mjs          # prints the designed numbers as verification

# 2. Create the demo registry (tags demo-start + demo-full)
demo/setup-registry.sh

# 3. Register the MCP server (name sc-demo — never collides with your other registries)
claude mcp add --scope user sc-demo --env DATABRICKS_TOKEN=<PAT> -- \
  registry serve --mcp --query --config "$HOME/supplychain-demo"
```

## Pre-flight checklist (10 min before every run)

```bash
demo/reset.sh full                 # registry in the finished state
node demo/seed.mjs                 # fresh warehouse data (optional but safe)
cd ~/supplychain-demo && claude mcp list   # sc-demo … ✔ Connected (8 tools)
registry validate                  # ✓ 67 objects valid
```
- Terminal font large; two tabs: one shell, one for `claude`.
- Kill anything on port 4000 (`registry ui` will want it).
- If capture acts are in the plan: `demo/reset.sh start` **after** checking the
  full state works (end in the state Act 2 needs).

---

## The 15-minute script

### Act 1 — The problem (1 min, no typing)
> "Every AI platform guesses what your business terms mean. 'Available inventory'
> — does that include quarantined stock? An LLM will confidently pick one. Your
> planners already *decided* this years ago. That decision lives in meetings and
> heads — not anywhere an agent can use. Let me show you the whole lifecycle of
> fixing that: capture → govern → serve."

### Act 2 — Capture meaning from people (3 min)
```bash
demo/reset.sh start && cd ~/supplychain-demo
registry ls        # (empty — "the registry knows nothing yet")
claude
```
In Claude: **"Draft context objects from transcripts/supply-chain.txt into the
supply_chain domain — entities, terms with counter-examples, relationships."**
- While it works, narrate the transcript on screen 2: *"a real planning workshop —
  'available inventory excludes quarantined, blocked, expired stock…'"*
- When drafts land, open **one** term: `registry show term.available_inventory`
> **Say:** "Look at `counter_examples` — what's *excluded*. That's the load-bearing
> part no schema ever captures. And `provenance` quotes the workshop verbatim."

*(Timing risk: live capture takes 2–4 min. Fallback: `demo/reset.sh full` and show
the already-captured objects — 'here's what a 30-minute capture session produced.')*

### Act 3 — Capture meaning from the warehouse (3 min)
```bash
export DATABRICKS_TOKEN=<PAT>
registry profile databricks --from workspace.supply_chain_demo
head -80 profiles/workspace.supply_chain_demo.json
```
> **Say:** "Deterministic — no LLM. Tables, column roles, and the *distinct values*
> inside low-cardinality columns." Point at `quality_status`: `released,
> quarantine, quality_hold, blocked, expired` — and at `cause`:
> `material_shortage, supplier_delay…`
>
> **The reconciliation moment:** "Those cause codes are *exactly* the vocabulary
> Sarah used in the workshop. Meaning from people and meaning from data just met —
> and the registry binds them into one governed term with aliases."
(If on `demo-start`, mention the `semantic-discovery` skill would now draft
entities per table; on `demo-full` it's already done — show the binding on
`registry show term.supply_constrained`.)

### Act 4 — Govern + the knowledge graph (3 min)
```bash
demo/reset.sh full        # ensure the rich state
registry validate         # ✓ 67 objects
registry ui               # -> Graph tab
```
- Graph view: *"15 entities, 16 typed relationships — SKU is the hub. Colors are
  knowledge layers: factual, process, authority."* Click `Approved To
  Manufacture` → *"an authority edge: agents may only propose approved sources."*
- Flash the editable inspector + **Propose changes**: *"stewards edit here, but
  nothing reaches main except through a branch and PR review. Git is the
  governance engine — CODEOWNERS, versioning, blast-radius diffs."*

### Act 5 — Serve to any agent, meaning → number (4 min) ⭐
```bash
cd ~/supplychain-demo && claude
```
Four prompts, in order (each escalates):
1. **"What does available inventory mean?"** → definition + counter-examples +
   *draft/approved status*. *"The agent consults governed meaning — via MCP, so any
   agent can."*
2. **"A planner logged the cause as 'supplier delay' — canonical value?"** →
   `resolve_value` → `supplier_delay`. *"Controlled vocabulary as a runtime
   service."*
3. **"How much NC-500-10 inventory do we have in Dallas?"** → **THE TWIN NUMBERS.**
   The skill applies the rule: `quality_status='released' AND expiry_date >
   current_date()` → **4,900**, and should note naive on-hand is **8,400**. If it
   gives only one number, follow up: *"and what would a naive SUM say?"*
   > **Say:** "8,400 vs 4,900. A text-to-SQL bot gives the first. The governed
   > answer excludes quarantine, quality hold, expired — because *the company
   > decided that*, in a rule, with an owner and a version."
4. **"What's our open revenue exposure by cause?"** → **$3.7M** across six
   canonical causes — and per `rule.revenue_exposure_is_not_lost_revenue`, the
   agent should *refuse to call it lost revenue*. Governance shaping language.

Close the act with the receipt:
```bash
tail -3 ~/supplychain-demo/.smartbots/serve-query-log.jsonl
```
> **Say:** "Every executed query, with the registry object ids it was derived from.
> Which meaning produced which number — an audit trail for AI answers."

### Act 6 — Close (1 min)
README's one-picture diagram (capture → govern → publish/serve).
> "Not text-to-SQL — **meaning-to-SQL**. The registry is git-native, so you own
> it: versioned, reviewed, portable across every platform and every agent.
> Rent retrieval. Author meaning. Own governance."

---

## The 5-minute cut
Act 1 (30s) → Act 4 graph only (60s) → Act 5 prompts 1+3+audit trail (3 min) →
close (30s). Start from `demo/reset.sh full`; skip capture entirely.

## Recovery table (all failure modes seen in real runs)

| Symptom | Fix |
|---|---|
| `/mcp` shows sc-demo **failed** | Stale/conflicting scope: `claude mcp list` → if "[Conflicting scopes]", `claude mcp remove sc-demo -s local` (keep user scope). Restart `claude`. |
| Agent says "execution disabled" | Server registered without `--query` — re-add per setup step 3. |
| `TABLE_OR_VIEW_NOT_FOUND` on profile | Wrong catalog/schema — it's `workspace.supply_chain_demo`. |
| `DATABRICKS_TOKEN is not set` | Export it in the shell (Act 3) — the MCP server has its own copy via `--env`. |
| Query returns odd/empty numbers | Data drifted — `node demo/seed.mjs` (idempotent) and re-ask. |
| `registry ui` port busy | `registry ui --port 4010`. |
| Desktop-app variant fails to spawn | GUI PATH: config must launch `/opt/homebrew/bin/node /opt/homebrew/bin/registry …`. |
| Live capture (Act 2) drags | `demo/reset.sh full`; narrate the finished objects instead. |

## Q&A crib

- **"Why not RAG?"** RAG retrieves text that *looks like* the question; this
  resolves the question into governed objects. Benchmarks: a semantic layer adds
  +17–23pp accuracy (arXiv:2604.25149); ontology-mediated access ~3× (arXiv:2405.11706).
- **"Why git?"** Review, diff, blame, CODEOWNERS, versioning — governance
  primitives for free, no vendor lock-in. Serving/graph stores are projections.
- **"What writes back?"** Agents never write meaning. Misses land in
  `serve-feedback.jsonl` → discovery backlog → human-reviewed drafts. Closed loop,
  human-gated.
- **"Multi-platform?"** Same registry publishes Genie instructions, Claude/MCP
  context, Neo4j schema, Glean glossary — one meaning, many runtimes.
