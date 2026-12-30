# Reconciliation demo — five-minute runbook

Move the reasoning to build time: an agent reads the SOP and explores the data
once, writes reconciliation rules into the context registry, and the run-time
job executes those rules with no model call.

Data: 60 card settlements and 59 ledger entries for January 2026 (synthetic),
with twelve planted exceptions. Everything runs locally on DuckDB.

## Before you go on (5 minutes)

From the repository root:

```bash
rm -rf ~/recon-demo && demo/reconciliation/setup.sh
```

Terminal 1, leave running:

```bash
demo/reconciliation/serve.sh
```

Terminal 2 is where you run commands. Check it works:

```bash
demo/reconciliation/run.sh --check
```

Terminal 3: `cd ~/recon-demo && claude`, accept the folder trust prompt, and
confirm `/mcp` shows `recon-registry`. Font size 24pt or larger in every window.

## The five minutes

| Time | Show | Command or file |
|---|---|---|
| 0:00 | Run time first. Six rules, 60 rows, about 60 ms, **model calls: 0**, answer key reproduced. | `demo/reconciliation/run.sh --check` |
| 0:40 | What a rule is: one plain sentence, one SELECT, the SOP sentence it came from, owner, status. | `~/recon-demo/domains/reconciliation/rules/recon_timing_difference.yaml` |
| 1:20 | Where rules come from. Wipe them: the engine still knows the two tables but not how they reconcile. | `demo/reconciliation/reset.sh start` then `demo/reconciliation/run.sh --check` → falls back to a model at run time (about 25 s); `--no-llm` stops instead |
| 1:40 | Build time. The agent measures candidate join keys on the data: `invoice_number = reference_id` links 93.3% of settlements, everything else 0%. | `demo/reconciliation/run.sh candidates` |
| 2:10 | Build time, the agent. Give Claude the SOP; it explores through the engine's query tool, writes the rule YAML, and verifies each rule by running it. | In Claude: *Read sops/SOP-FIN-012-card-settlement-reconciliation.md, explore the two tables, and author the reconciliation rules in the registry.* |
| 3:30 | Run time again, no restart. The engine reloaded when the files were saved. | `demo/reconciliation/run.sh --check` |
| 4:00 | The audit trail: every query, the rule id it came from, the registry version. | `tail -3 ~/recon-demo/.smartbots/serve-query-log.jsonl` |
| 4:20 | What broke, and the lesson (below). | talk |

If the live build runs long, say so, run `demo/reconciliation/reset.sh full`
(the same rules, prepared earlier), and carry on from 3:30. Let Claude keep
working in its window.

## What to say at "what broke"

- **Fuzzy lookup answered the wrong question.** Asking the engine for an
  undefined concept used to return the nearest defined one, confidently. Lookup
  now goes exact id, then governed synonym, then close wording only when the
  match covers most of the phrase; otherwise it returns candidates or nothing.
- **A naive join inflates the match count.** One invoice was posted to the ledger
  twice, so a plain join reports 52 matches for 51 settlements. The rule pairs
  each settlement with the earliest posting and reports later ones as duplicates.
- **Timing is not an error.** Two payments posted in February. The SOP says to
  report them, not raise them; a rule that only compares amounts calls them
  matched and hides it.
- **What does not compile to a rule.** Free-text matching and one-off
  explanations still need a model. The claim is narrower: logic that repeats
  every run should be discovered once.

## Reset between rehearsals

```bash
demo/reconciliation/reset.sh full
```

Start a new `claude` session after a reset so the earlier build is not in its context.
