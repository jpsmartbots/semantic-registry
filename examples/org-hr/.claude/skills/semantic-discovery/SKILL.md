---
name: semantic-discovery
description: >-
  Run a guided, hand-in-hand semantic discovery session over a platform profile
  (profiles/*.json produced by `registry profile`). Use when the user says "run
  semantic discovery", "discover the semantics", "extract semantics from the
  profile", "ingest the warehouse interactively", or wants to turn a profiled
  schema into a COMPLETE governed semantic layer — entities, relationships (the
  knowledge graph), terms with value sets, business rules, and metric candidates.
  Interactive and RESUMABLE: proposes in batches, asks only where uncertain,
  tracks coverage in a ledger, writes reviewable DRAFT YAML. Never publishes.
---

# Guided semantic discovery from a profile

This turns a **deterministic profile report** (`profiles/<source>.json`, produced
by `registry profile <platform> --from <scope>`) into a **complete governed
semantic layer**, working *hand in hand* with the human. You propose; they decide.
The profile is structural evidence; the meaning — definitions, canonical aliases,
which shared key is the same entity, what a rule actually is — comes from the
conversation. Cover the **whole** profile, not a sample.

Author objects using the exact field shape, id prefixes, folder layout, and `kind`
values defined in the **`semantic-authoring`** skill ("The object shape" +
sections 4b/4c). This skill governs the *process*; that one governs the *schema*.

## Prerequisites

- A profile exists in `profiles/`. If none, tell the user to run e.g.
  `registry profile databricks --from <catalog.schema>` first, then return.
- Read the **entire** target profile JSON before proposing anything.

## The coverage ledger (this is what makes it resumable + complete)

Maintain a markdown ledger next to the profile at
`profiles/<source>.discovery.md`. It is the single source of truth for "what's
left". **On every session start, read it if it exists and resume from the first
unfinished row** — do not restart. Format:

```md
# Discovery ledger — <source>   (updated <date>)
Domain: <domain>   Profile: profiles/<source>.json

| table | decision | entity | terms+values | relationships | rules/metrics | status |
|-------|----------|--------|--------------|---------------|---------------|--------|
| close_entities | keep | ✅ entity.close_entity | ✅ 3 | ✅ | — | done |
| demo_gl_cash   | skip (demo) | — | — | — | — | skipped |
| close_tasks    | keep | ⬜ | ⬜ | ⬜ | ⬜ | pending |
```

Update the row as each artifact lands. `status`: pending → in-progress → done/skipped.

## The protocol — five phases

Batch your proposals and questions **per phase**, not per column. Aim for a handful
of questions per phase (target ≲ 20 total across the whole schema), never a
question per field. If a phase would generate many trivial confirmations, present
them as one table for a single "looks right?" sign-off.

### Phase 0 — Orient & scope  *(one sign-off)*
Read the whole profile. Then present:
- an **inventory** of every table with row count + one-line guess at what it is;
- proposed **groupings**: core business / audit-log / **skip** (demo, staging,
  `_bak`, `tmp`, `_stg`, obvious fixtures);
- a proposed **domain name** (or a few domains) for the objects.
Ask the user to confirm scope + domain. Then write the ledger with a row per table.

### Phase 1 — Entities & relationships  *(the knowledge-graph skeleton)*
Cross-table pass. Propose:
- one **`entity`** per kept table (+ a `source_mappings` binding to its table);
- **`relationship`** objects from shared/foreign keys — pick `subject`/`object`,
  `cardinality`, `directed`, a concise verb `label`, and a KG `kind`;
- when the SAME key appears across tables, propose ONE entity, not many.
Confirm the entity names + the edges (a table of proposed relationships for one
sign-off). Write the entity + relationship + source_mapping drafts. Update ledger.

### Phase 2 — Terms & value sets  *(vocabulary, table by table)*
For each kept table, using the profiled column `role`:
- **`dimension`** → a `business_term` with a **`values:`** set from the profiled
  values, **canonicalizing aliases** (value `us-east-1`, aliases `["North Virginia",
  "N. Virginia"]`). Only include values/aliases you're confident about.
- **`measure`** → note as a metric candidate (Phase 3), don't invent a term.
- **`key`** → note as a join key on the relevant relationship/entity.
Ask only where a definition or a canonical alias is genuinely ambiguous. Write
drafts as you finish each table and tick its ledger row immediately (so a crash /
new session resumes cleanly).

### Phase 3 — Rules & metrics  *(elicited — the part not in the data)*
Where a table/column **implies** governed logic, ASK and capture it:
- a table like `*_rules`, a status/threshold column, or a matching/approval
  workflow → propose a **`business_rule`** (`kind: decision`), but get the actual
  threshold/logic from the user — the profile only reveals its *existence*.
- a meaningful `measure` column worth governing → propose a **`metric`** /
  `metric_view` candidate and confirm the definition.
Draft only what the user confirms; list the rest as open questions.

### Phase 4 — Consolidate & validate
- **Dedup across tables**: merge repeated terms into one governed term (one
  `region`, not six) with all source bindings; reconcile alias spellings.
- Run **`registry validate`**; fix schema/reference **errors** (an `owner-missing`
  warning on a draft is expected — add owner to questions, don't invent it).
- Run **`registry plan`**; suggest **`registry ui`** for the human to review the
  objects + the graph. Summarize what was created and the open questions.

## Interaction principles

- **Hand in hand, not one-shot.** Show proposals, invite correction, then write.
- **Ask, don't invent.** Uncertain definition / alias / cardinality / owner → a
  question, never a confident guess. A wrong-but-confident definition is the exact
  failure this registry exists to prevent.
- **Batch.** Group confirmations into tables; keep the question budget small.
- **Write incrementally + update the ledger** after each table, so the session is
  always resumable.
- **Low-cardinality value sets only** unless the user asks for more (avoid dumping
  high-cardinality / PII columns into git).

## Guardrails (do not violate)

- Everything is `status: draft`, `version: 0.1.0`, with `provenance` recording the
  source table (`databricks:<catalog.schema.table>`, `profiled`). Never `approved`.
- **Never run `registry publish`; never commit to `main`.** Open a branch
  (`git checkout -b discover/<domain>`) and commit drafts for review.
- Cover the **whole** profile (the ledger proves it) — but skip fixture/staging
  tables, noting why in the `decision` column.

## Commands

Use the bare **`registry`** CLI (on PATH; if not found, `pnpm exec registry`):
`registry ls` / `show` (dedup), `registry validate` (after each phase),
`registry plan`, `registry ui` (human review). See `semantic-authoring` for the
full object schema.
