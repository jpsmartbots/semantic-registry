# Reconciliation registry

This folder is a governed context registry for reconciling card settlements to
the general ledger. Objects are YAML under `domains/reconciliation/`. The context
engine serves them through the **`recon-registry`** MCP server (`define`,
`metric`, `resolve_value`, `neighborhood`, `search`, `query`). The warehouse is
DuckDB, read-only: `workspace.recon.card_settlements` and `workspace.recon.gl_entries`.

At run time no model is involved: `recon.py run` reads every rule from the engine
and executes its SQL. Your job is the build step: turn an SOP plus what the data
shows into rules that program can run.

## Authoring reconciliation rules

Use the `semantic-authoring` skill, with these conventions (they win where the
skill differs):

- Read the SOP in `sops/`. Read `profiles/workspace.recon.json` for the real
  columns and values. Do not invent column names.
- Explore before you write. Use the `query` tool to test ideas against the data:
  which column pair links the two sources and what share of rows it links,
  whether amounts need a tolerance, whether a key repeats on either side.
- One `business_rule` per outcome the SOP names, with id `rule.recon_<outcome>`
  (`matched`, `amount_mismatch`, `timing_difference`, `missing_in_ledger`,
  `ledger_without_settlement`, `duplicate_posting`). Each has:
  - `definition`: one plain sentence a finance analyst can check;
  - `source_mappings: [{ platform: warehouse, ref: <one SELECT> }]` — set-based
    SQL (a `WITH … SELECT` is fine) whose first column is `record_id` (the settlement's `transaction_id`, or
    the ledger `entry_id` for ledger-side outcomes);
  - `provenance` quoting the SOP sentence it implements;
  - `status: draft`, `owner` as the SOP names it, `kind: decision`.
- Model what you find, not only the rules, so the knowledge graph shows it
  (`entities/` and `relationships/`, all `status: draft`):
  - the thing both sources identify in common, as its own entity (here the
    invoice), with a relationship from each source to it;
  - `rel.settlement_posted_as_gl_entry` between the two source entities
    (`kind: process`);
  - `entity.reconciliation_break` (`kind: risk`) with a relationship to each
    source it can be raised on;
  - the team the SOP makes responsible, as an entity (`kind: authority`) that
    reviews breaks.
- Also draft a `metric.recon_match_rate` (under `metrics/`) whose
  `ref` is a complete SELECT.
- `recon.py run` executes these rules as written: it looks up every
  `rule.recon_*`, runs its `ref`, and reads `record_id`.
- **Verify every rule by running it** through `query` before you finish. Report
  the row count per outcome, and check that each settlement lands in exactly one
  settlement-side outcome. A rule that does not hold on the data is not done.
- Finish with `registry validate` and a short summary: the rules, their counts,
  and questions for the data steward. Work on a branch `capture/<topic>`.
