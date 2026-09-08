# Norvale Components — Demo Playbook (15–20 min)

> **New to this demo, or setting up a fresh laptop? Start with [RUNBOOK.md](RUNBOOK.md)** —
> zero-assumption, copy-paste steps for setup and the run. This playbook is the
> condensed stage version for someone who has already run it.

**Story:** Norvale Components (~$2B precision-components maker — power modules,
connectors, sensors — sold to automotive/aerospace/industrial OEMs) runs on
Databricks. Six weeks ago sales confirmed an automotive pull-in for part
**PM-840** against a dashboard showing **8,400 units** in Dallas; the real
shippable position was **4,900** (quarantine, quality hold, expired date codes).
Line-down escalation, air freight, penalties. Post-mortem: *"Every system was
right — they just meant different things by 'available'. The model isn't the
problem. We never wrote down what our words mean."*

**Numbers to memorize:** 8,400 → **4,900** (900 date-code restricted) · **$3.7M**
open exposure · 62 governed objects.

**No repos are ever created.** One local folder (`~/norvale-demo`, local git
only), reset between runs.

**Runs with no cloud account.** Data lives in `~/norvale.duckdb` (local mode);
only step 3's warehouse scan needs a real Databricks workspace — see RUNBOOK A7.

---

## Before every demo (5 min)

```bash
cd ~/Documents/code/projects/context-registry
demo/reset.sh full        # registry to finished state, branches pruned
demo/preflight.sh         # checks CLI, tags, MCP, token, twin numbers, port
```
If preflight complains, its messages say exactly what to fix.
Optional data refresh: `node demo/seed.mjs` (needs DATABRICKS_* env).

---

## The demo — 6 steps

### 1. The incident (talk only, 2 min)
Tell the PM-840 story above. Thesis: meaning must be authored, governed, owned.

### 2. Capture from people (3 min)
```bash
demo/reset.sh start && cd ~/norvale-demo && registry ls   # empty
claude
```
> **Prompt:** Draft context objects from transcripts/supply-chain.txt into the
> supply_chain domain — entities, terms with counter-examples, AND relationship
> objects (rel.*) connecting the entities, each with a relation: block
> (subject/object entity ids, cardinality, directed) and a KG kind.

*(If the Graph tab later shows 0 relationships, follow up in the same session:
"Now draft the relationship objects between the entities you just created.")*

While it runs, show the transcript. When done:
```bash
registry show term.available_inventory
```
**Say:** "Counter-examples — what's *excluded*. And provenance quotes the workshop."
*(Running long? Skip live capture: `demo/reset.sh full` and show the objects.)*

### 3. Capture from the lakehouse (3 min)
```bash
demo/reset.sh full && cd ~/norvale-demo
export DATABRICKS_TOKEN=<PAT>
registry import databricks --from workspace.norvale_scm    # Priya's Metric View → drafts
registry profile databricks --from workspace.norvale_scm   # scan tables + values
grep -A9 '"cause"' profiles/workspace.norvale_scm.json | head -12
```
**Say:** "The import honors what data engineering already built. And the profile
found the warehouse's vocabularies — `cause` has exactly the six values Sarah
listed in the workshop. Meaning from people and data just reconciled."

### 4. Govern + knowledge graph (2 min)
```bash
registry validate && registry ui     # → Graph tab
```
Click around the graph (part is the hub; authority edges = qualified_at,
eligible_for_segment). Flash the editable inspector + Propose.
**Say:** "Edits go to a branch, PR review is the gate. Git is the governance engine."

### 5. The agent — the re-enactment (4 min) ⭐  (Ctrl+C the UI first)
```bash
claude
```
Four prompts, in order:
1. *What does available inventory mean?*
2. *A planner logged the cause as "resin allocation" — what's the canonical value?*  → `material_shortage`
3. ⭐ *How many PM-840 can we ship to the automotive customer from Dallas?*  → **4,900** (follow-up if needed: *and what would a naive on-hand SUM say?* → 8,400)
4. *Generate this week's Monday Supply Review as a PowerPoint.*  → the weekly-supply-review skill builds a 6-slide .pptx on the Desktop: **$3.7M exposure** by cause (never "lost revenue"), constrained parts, the twin-number inventory-truth slide, mitigations PENDING APPROVAL, registry version on the title.

Then the receipt:
```bash
tail -3 ~/norvale-demo/.smartbots/serve-query-log.jsonl
```
**Say:** "Every number traceable to the definition and version it was computed
under. Not text-to-SQL — meaning-to-SQL, with an audit trail."

### 6. Close (1 min)
README diagram. "Same registry feeds Genie, Claude, Neo4j, Glean. Rent
retrieval. Author meaning. Own governance."

---

## If something breaks

| Symptom | Fix |
|---|---|
| MCP failed / conflicting scopes | `claude mcp list`; remove stale entry (`claude mcp remove sc-demo -s local`), restart claude |
| "execution disabled" | sc-demo registered without `--query` — re-add (see setup-registry.sh output) |
| Any query fails / returns nothing | `demo/warehouse-up.sh` — the SQL warehouse sleeps when idle |
| Token/warehouse errors | Re-export DATABRICKS_TOKEN; `node demo/seed.mjs` re-verifies |
| Numbers look wrong | `node demo/seed.mjs` (idempotent re-seed) |
| Live capture too slow | `demo/reset.sh full`, show finished objects |
| Port 4000 busy | `registry ui --port 4010` |

## One-time machine setup (already done on this laptop)
`node demo/seed.mjs` → `demo/setup-registry.sh` → register MCP:
`claude mcp add --scope user sc-demo --env DATABRICKS_TOKEN=<PAT> -- registry serve --mcp --query --config "$HOME/norvale-demo"`
