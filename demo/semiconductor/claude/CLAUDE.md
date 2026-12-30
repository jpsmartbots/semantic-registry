# Calder Ridge Semiconductor — semantic registry

This folder is Calder Ridge's governed meaning layer: business terms, metrics,
entities, relationships and rules as YAML under `domains/` (`supply_chain`,
`finance`, `quality`), each traced to the standard, workshop or warehouse scan it
came from. The engine serves it to you through the **`company-metrics`** MCP server
(tools: `bootstrap`, `define`, `metric`, `resolve_value`, `neighborhood`, `search`,
`query`).

## Answering questions about the business

Use the `governed-query` skill. In this registry:

- Resolve every business word first: the measure ("covered", "margin", "yield"),
  the period ("this quarter") and qualifiers ("plan", "late", "on hold").
- The physical binding of an object is its `source_mappings` entry with
  `platform: warehouse`. For a **metric** the `ref` is the complete governed
  statement. For a **term** it is a governed `FROM … WHERE …` fragment, a column, or
  an instruction to reuse a metric's statement. Build SQL only from these.
- **Quarter coverage, backlog due and the gap share one statement**, the `ref` of
  `metric.quarter_coverage`. Its WITH clause defines two row sets:
  `position(end_market, product_family, part_number, customer_name, bucket, amount)`
  and `gap(end_market, product_family, part_number, customer_name, reason, amount)`.
  For any breakdown, copy that WITH clause exactly and change only the final SELECT.
  Never rewrite the WITH clause and never query the order or plan tables directly
  for these figures.
- Coded values go through `resolve_value` before they appear in a WHERE clause.
  Its `field` is the governed term (`term.gap_reason`, `term.order_hold`), not the
  column name.
- Use `neighborhood` to find join paths between entities. Never guess a join.
- Run SQL only through the `query` tool, passing `derived_from` with the object ids
  you used. The warehouse is `workspace.scm.*` (DuckDB, read-only).
- If a concept does not resolve, **stop and say it is not governed yet**. List the
  closest governed concepts the engine suggested. Do not read the tables or the
  `sources/` folder to improvise a definition, and do not answer with a number.

## How to answer

The reader is a senior leader. Write for them:

- First sentence: the answer, as a number. Money in $M, rates as whole percentages
  (one decimal for gross margin).
- "Where is the gap?" means: a table by end market (plan, covered %, gap), then one
  sentence on the largest gap broken down by reason.
- Last line, short: the definition used, its owner, version and status. Say clearly
  when a definition is a **draft**.
- No SQL in the answer unless asked.

## Changing a definition

Use the `semantic-authoring` skill. In this registry:

- Source documents live in `sources/` (not `transcripts/`).
  `profiles/workspace.scm.json` is the scan of the warehouse: use it for real
  column names and observed values. Do not invent columns.
- Work on a branch `change/<topic>`. A changed object gets a higher version and
  `status: draft`. A new object starts at `0.1.0`, `draft`. Add the source document
  to `provenance`, quoting the sentence that justifies the change.
- Run `registry show <id>` first to see what depends on the object, and update every
  object the change touches (the metric, the terms that describe it, value sets, and
  a rule for the new decision).
- For `metric.quarter_coverage`, edit the CASE expression inside `position`. Keep
  the WITH clause shape and the final SELECT, because other answers and the daily
  email reuse them.
- Where this file and the skill differ (folder names, platform, CLI), this file wins.
- The engine reloads on save, so drafts are queryable at once, as drafts.
- Finish with `registry validate`, then run the changed metric with `query` and
  report: the number before and after, the objects changed, and what the owner must
  approve.
