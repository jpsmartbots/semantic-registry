# Aldermoor Credit Union — semantic context registry

This folder is Aldermoor's governed meaning layer: business terms, metrics,
entities, relationships and rules as YAML under `domains/membership/`, each one
traced to the SOP or data profile it came from. The context engine serves it to
you through the **`member-registry`** MCP server (tools: `bootstrap`, `define`,
`metric`, `resolve_value`, `neighborhood`, `search`, `query`).

## Answering data questions

Use the `governed-query` skill. In this registry:

- The physical binding of an object is its `source_mappings` entry with
  `platform: warehouse`. For a **metric** the `ref` is the complete governed
  SELECT. For a **term** the `ref` is a governed `FROM … WHERE …` fragment (or a
  per-member expression) to compose into a query. Build SQL only from these.
- Coded values (`status_cd`, `life_stage_cd`, `acq_channel_cd`, product family,
  platform…) go through `resolve_value` before they appear in a WHERE clause.
  Its `field` is the governed term (`term.life_stage`, `term.membership_status`),
  not the column name.
- Use `neighborhood` to find join paths between entities. Never guess a join.
- Run SQL only through the `query` tool, passing `derived_from` with the object
  ids you used. The warehouse is `workspace.acu.*` (DuckDB, read-only).
- If a concept does not resolve, **stop and say it is not governed yet**. List
  the closest governed concepts the engine suggested. Do not read the tables or
  the SOP folder to improvise a definition, and do not answer with a number.
- Always state the definition the number was computed under, its owner, its
  status, and the SOP it came from. Flag `draft` objects clearly.

## Adding knowledge from a new SOP

Use the `semantic-authoring` skill. In this registry:

- Source documents live in `sops/` (not `transcripts/`).
- `profiles/workspace.acu.json` is the profile of the warehouse: tables,
  columns, and the distinct values of coded columns. Use it to bind new objects
  to real columns and to build value sets. Do not invent column names.
- Follow the conventions of the existing objects: ids `term.*`, `metric.*`,
  `entity.*`, `rel.*`, `rule.*`; domain `membership`; bindings as
  `source_mappings: [{ platform: warehouse, ref: … }]`; provenance quoting the SOP.
  Reuse the governed predicates of existing terms (active member, primary
  relationship member, product depth) rather than restating them differently.
- Where this file and the skill differ (folder names, platform, CLI), this file
  wins. Use the owner the SOP names. Do not give a metric a label that is
  already a synonym of a term (name counts "… Count").
- New objects are `status: draft`. Work on a branch `capture/<topic>`. The
  engine reloads on save, so drafts are queryable at once — as drafts.
- Finish with `registry validate`, then a short summary: objects drafted, graph
  edges added, and questions for the data steward.
