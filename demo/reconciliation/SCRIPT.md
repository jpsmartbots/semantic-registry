# Narration script — five minutes

**Audience:** builders. They want the thing running, the internals, real numbers,
and what broke. No company story, no market size, no slides. Say "I", say what
the code does, and name the limits before someone asks.

**This now runs about six minutes.** To get back to five, cut in this order: the candidates command,
the rule page in the UI, the SQL workbench queries, then the second graph view.
The audit trail is now a question-time item, not a beat.

**Before you start:** registry at `demo-full`, engine running in terminal 1,
fresh `claude` in terminal 3, and two browser tabs:

- **Registry UI** (`./ui.sh` in terminal 4, `http://localhost:4001`), on the Graph page
- **SQL workbench** (`./db.sh` in terminal 5, `http://localhost:4213`), with `queries.sql` query 4 and 5 already pasted into two cells

And these tabs open in the editor, in this order:

1. `demo kit/recon.py`
2. `registry/domains/reconciliation/rules/recon_timing_difference.yaml`
3. `registry/sops/SOP-FIN-012-card-settlement-reconciliation.md`
4. `demo kit/walkthrough.ipynb` (kernel selected, first cell already run)

Words in *italics* are what you say. Everything else is what you do.

---

## 0:00 — Open on the run (40 s)

**Do:** terminal 2 → `./run.sh --check`

*"What if we moved some of an agent's intelligence from run time to build time?
This is a month-end reconciliation: 60 card settlements against 59 ledger
entries. It just ran. Six rules, twelve exceptions found, about 60
milliseconds, and this number here: model calls, zero."*

**Point at:** `model calls: 0`, the `ms` figure, and `answer key: all 12
exceptions and 51 matches reproduced`.

*"There is no LLM in this path. So where did the logic come from?"*

## 0:40 — The runner has no logic in it (20 s)

**Do:** tab `recon.py`. Scroll to line 29 (`governed_rules`) and line 49.

*"This is the whole run-time job. It asks a local server for every object named
rule dot recon, takes the SQL out of each one, and runs it. No rule is written
in this file. If it finds no rules, it falls back to asking a model."*

**Point at:** line 18 (`ContextClient`, the only non-standard import), line 49
(`derived_from=[rule["id"]]`).

## 1:00 — What a rule is (30 s)

**Do:** tab `recon_timing_difference.yaml`.

*"Here is one rule. Line 4: one sentence a finance person can check. Line 29: one
SELECT. Line 33: the sentence from the operating procedure it implements.
Line 16: what it is not. Owner, version, status draft, in git. That is the
context registry: typed YAML, served over MCP and REST, and the server itself
never calls a model."*

**Point at:** `definition` (4), `counter_examples` (16), `ref` (29), `quote` (33),
`status: draft` (9).

## 1:30 — Take the rules away; the same command now needs a model (45 s)

**Do:** terminal 2 → `./reset.sh start` (the `rules` folder disappears from the
tree), then the same command as before: `./run.sh --check`

*"Rules gone. Same command. With nothing in the registry it does what most
agents do: hands the procedure and a query tool to a model and lets it work it
out at run time."*

It takes about 25 seconds. While it runs, switch to the **Registry UI → Graph**,
refresh the page and click **Re-layout**:

*"While that thinks: this is what the registry knows right now, as a graph. Two
islands. Settlements know their merchant and card network. Ledger entries
know their account. Nothing connects the two, because nothing in the schema
says how. That gap is what the model is working out, right now, and will work
out again on every run."*

**Point at:** the empty space between Card Settlement and GL Entry; the object
count at top right (5 entities, 3 relationships).

Switch back to terminal 2.

When it prints:

*"Same twelve exceptions. 25 seconds instead of 80 milliseconds, six model
turns, about 30 cents, every run. It got it right this time; nothing
guarantees the same SQL tomorrow."*

**Point at:** the seconds, `model turns`, the cost. Read the numbers off the
screen; they vary run to run.

## 2:15 — Build time: start the agent, then talk over it (90 s)

**Do:** terminal 3 → paste:

> Read sops/SOP-FIN-012-card-settlement-reconciliation.md, explore the two tables, and author the reconciliation rules in the registry.

*"This is the build step, and this is where the reasoning model belongs. It gets
three things: the procedure, a profile of the tables, and a read-only query
tool."*

**Do while it works:** tab `SOP-FIN-012…md`, scroll to section 4 (Outcomes).

*"So do that reasoning once. Same procedure, same tools, but the output is
rules, not answers. Note 'timing difference: report it, do not raise an
exception.' That sentence becomes a rule."*

**Do:** terminal 2 → `./run.sh candidates`

*"It does not trust the document alone. This is the kind of check it runs: every
pair of columns across the two tables, and what share of settlements find a
ledger row. Invoice number to reference: 93 percent. Everything else: zero.
The four that don't link are real exceptions."*

**Do:** back to terminal 3. Point at its query calls and the files appearing in
the tree under `rules/`.

*"It writes a rule, runs it, checks the count, and checks that every settlement
lands in exactly one outcome. A rule that doesn't hold on the data isn't done."*

**If it is still working at 3:45:** *"I'll let that finish; here is one it made
earlier."* Terminal 2 → `./reset.sh full`.

## 3:45 — Run time again (15 s)

**Do:** terminal 2 → `./run.sh --check`

*"Same program, no restart; the server reloaded when the files were saved.
Twelve exceptions, zero model calls, back to milliseconds."*

**Point at:** the new `registry sha256:…` and `(draft)`.

## 4:00 — The graph after the build (20 s)

**Do:** Registry UI → Graph, refresh, **Re-layout**.

*"Same graph, after the build. The islands are joined. The agent found that the
invoice is the one thing both sides carry, so there is an Invoice node between
them. Red is what can go wrong: a reconciliation break, raised on either side.
Dashed means draft: an agent proposed it, and a person has not approved it
yet."*

**Point at:** the Invoice node between the two sources, the red Reconciliation
Break node, the dashed outlines, the layer chips along the top.

**Only if you are under 4:15:** click Catalog → Business rules → Timing
Difference, and show the same rule you opened as YAML, as a page.

## 4:20 — Hybrid: the agent only where judgment is needed (start it, talk over it)

**Do:** terminal 2 → `./resolve.sh`. It takes about 40 seconds. Start it, then
go straight into "What broke" and come back when it prints.

*"Rules don't make the agent redundant; they decide where it is worth calling.
The rules just closed 53 of 63 records for free. Only the ten open breaks go
to an agent, each with its governed definition, and it investigates."*

When it prints, scroll to two entries and read one line from each:

- **TXN-0012** (high confidence): *"It noticed the two amounts differ in one
  digit, exactly 10.00: a keying error. No rule says that."*
- **TXN-0028** (low confidence): *"And here it says the data does not show a
  cause. It proposes; a person decides. Nothing was changed."*

**Point at:** `the model looked at 10 records, not 63`, and the confidence labels.

*"And when it finds the same cause every month, that becomes a rule at the next
build. That is the loop."*

## What broke (40 s, while the hybrid run is going)

*"Three things broke on the way here.*

**Do:** switch to the SQL workbench. Run the cell with query 4 (shows 52), then
query 5 (the two ledger rows for INV-0055).

*One: a plain join gave me 52 matches for 51 settlements, because one invoice
was posted to the ledger twice. Here are the two rows. The rule now pairs each settlement with the
first posting and reports the second as a duplicate. And the two postings have
the same date, so 'first' needed a tie-break the procedure never specified.*

*Two: lookup. Asking the registry for something it had no definition for used
to return the nearest thing, confidently. Now it goes exact id, then approved
synonym, then close wording, and otherwise returns nothing and logs the miss.*

*Three, the limit: this is exact key plus amount tolerance on 60 rows. Fuzzy
matching on what's left over, and one-to-many matches, are not in this demo.
The claim is narrow: logic that repeats every run should be discovered once,
reviewed by a person, and then run without a model."*

**Stop.** Take questions.

---

## Likely questions

- **"Why not just have the model write a SQL script once?"** That is what this
  is, plus the parts a script lacks: the sentence it implements, where that
  came from, an owner, a version, and a log tying each run to it.
- **"What happens when the SOP changes?"** Edit or re-derive the rule, review the
  diff, and the registry version changes; the log shows which version produced
  which run.
- **"Scale?"** The rules are set-based SQL, so they run where the data is. This
  demo is DuckDB on a laptop; I have not benchmarked it on large tables.
- **"What model?"** Claude Code for the build. Nothing at run time.
- **"How do you audit a run?"** Notebook, last cell: every query is logged with
  the rule it came from and the registry version that served it.
- **"Is the graph a graph database?"** No. It is drawn from the same YAML files:
  entities and relationships are objects in git, like the rules. The live
  build may draw a slightly different graph from the prepared one, because the
  agent chooses what to model.
- **"Can I see the tables?"** SQL workbench, left panel: workspace → recon. Two
  tables, 12 columns, no declared link between them (query 2 in `queries.sql`).
- **"Is the data real?"** No. Synthetic, with twelve planted exceptions and a
  known answer key, which is what `--check` compares against.
- **"Is it open source?"** Answer according to what you decide about the
  repository before the talk.
