---
name: semantic-authoring
description: >-
  Turn tribal knowledge — workshop recordings, meeting transcripts, notes, or
  existing platform artifacts — into governed DRAFT context objects in this
  semantic registry. Use when the user drops a transcript in transcripts/, says
  "capture these terms", "draft objects from this workshop", "we call it X…", or
  asks to add business definitions/metrics/entities from a conversation. Produces
  reviewable YAML drafts; never publishes.
---

# Authoring semantics from conversations

This repository is an **enterprise semantic context registry**: the governed,
versioned definitions (terms, metrics, entities, rules) that AI platforms
consume. Your job with this skill is to convert unstructured business knowledge
into **draft** context objects that a human steward then ratifies. You draft;
the human decides.

## Where things live

- Definitions: `domains/<domain>/<folder>/<slug>.yaml`
  (`terms/`, `metrics/`, `entities/`, `rules/`, `sources/`, `agents/`, `feedback/`).
- Source material: `transcripts/` (recordings, transcripts, notes you work from).
- Golden checks: `tests/golden/`.

## The CLI is your toolkit (run, don't reinvent)

Run the **`registry`** command directly (it is on your PATH). If a bare `registry`
isn't found, this repo installed the framework as a dependency — use
`pnpm exec registry <cmd>` instead. Do not hand-roll validation or publishing:

- `registry ls` / `registry show <id>` — see what already exists (for dedup).
- `registry new <type> <name> --domain <d>` — scaffold a file, or write YAML directly.
- `registry validate` — schema + reference + version checks. **Run after every draft.**
- `registry plan` — shows the downstream blast radius of your changes.
- `registry ui` — the human's review surface.
- **Never run `registry publish`.** Publishing is a human/CI action.

## The object shape (author these fields)

```yaml
id: term.active_employee          # prefix.snake_case; prefix must match type
type: business_term               # business_term|metric|entity|business_rule|source_mapping|agent_contract|feedback_signal
label: Active Employee
definition: >-                    # the authoritative meaning, in business language
  ...
domain: hr
owner: ""                         # accountable steward; use "" if not stated (drafts may omit it)
version: 0.1.0                    # start new drafts at 0.1.0
effective_date: "2026-07-09"
status: draft                     # ALWAYS draft for AI-authored objects
kind: factual                     # entities & relationships: the KG layer (see 4c)
synonyms: [active headcount]
counter_examples:                 # REQUIRED thinking: what is EXCLUDED / the constraint
  - Contractors are excluded
entities: [employee]              # bare entity names this depends on
references: [entity.employee]     # full ids this depends on
target_platforms: [databricks, claude]
source_mappings: []
provenance:                       # WHERE the meaning came from — always record it
  - source: workshop 2026-06-12 supply-chain planning
    ref: transcripts/2026-06-12-supply-chain.md
    quote: "RCF is constrained because of supply..."
```

## Procedure: transcript → draft objects

1. **Read the source** from `transcripts/` (or the pasted text).
2. **List candidate concepts** — the jargon, acronyms, metrics, and entities the
   business people used. Keep the exact phrasing they used.
3. **Dedup first.** `registry ls` and skim `domains/` — if a concept already
   exists (possibly under a different name), propose an edit/synonym, not a new object.
4. **Draft each object.** For every concept, write a YAML file with:
   - a plain-language `definition`;
   - `counter_examples` — actively hunt the transcript for what's **excluded** and
     any **constraint** ("constrained *by supply*"). This is the load-bearing part;
   - `provenance` with the `source` and a `quote` of the actual words;
   - `status: draft`, `version: 0.1.0`;
   - `references`/`entities` links to related objects (existing or newly drafted);
   - `owner` **only if stated** — otherwise leave blank and raise a question.
4b. **Draft the graph — relationships between the entities.** Conversations
   describe not just *things* but how they *relate* ("franchises source from
   suppliers", "employees report to managers", "a supplier supplies products").
   For each such statement, draft a `relationship` object connecting the entities
   you drafted:
   - `type: relationship`, id `rel.<verb>` (e.g. `rel.supplies`, `rel.reports_to`),
     and a **concise `label`** — the predicate only ("Supplies", "Reports To"), not a
     full "Subject verb Object" sentence (the graph shows the two entities already);
   - a `relation:` block with `subject` + `object` (the entity ids), `cardinality`
     (`one_to_one|one_to_many|many_to_one|many_to_many`), `directed`, and an
     optional `inverse_label`;
   - `definition`, `counter_examples`, and `provenance` like any object.
   **Infer cardinality/direction only if the transcript makes it clear; otherwise
   pick the most likely value and add a clarifying question** ("Is a product
   supplied by exactly one supplier, or many?"). Relationship endpoints must be
   `entity` objects — draft the entities first.
4c. **Classify the KG layer (`kind`).** Tag every entity AND relationship with a
   `kind` — the *nature* of the knowledge — from: **temporal** (events / dated
   facts, "listed on 2024-07-12"), **factual** (static structural facts, "is a
   subsidiary of"), **process** (workflow / sequence, "feeds into"), **authority**
   (governance / control, "is auditor of", "is governing body of"), **decision**
   (choices / approvals), **risk** (risk ratings / exposures, "ESG rating assigned
   to"). Pick the best fit; if genuinely ambiguous, choose the most likely and note
   it. Orgs may add custom kinds too (validation only warns).
5. **Validate.** Run `registry validate` and fix schema/reference **errors**.
   A `owner-missing` **warning** on a draft is EXPECTED and fine — do not try to
   fix it by inventing an owner or deleting the field; add it to your questions
   instead. Drafts are allowed to be incomplete; owner is only required to approve.
6. **Show the blast radius.** Run `registry plan`.
7. **Summarize for the steward**: the drafts created, the links proposed, and a
   short list of **clarifying questions** for everything the transcript did not
   settle (owners, ambiguous constraints, unclear scope).
8. **Open a PR** for review: create a branch (`git checkout -b capture/<topic>`),
   commit the drafts. **Do not push to `main`. Do not publish.**

## Ingest from a Databricks profile

`registry profile databricks --from <catalog.schema>` writes `profiles/<…>.json` —
a deterministic scan of tables, columns, comments, and (for low-cardinality columns)
their **distinct values**.

> For a **guided, interactive, whole-schema** run — proposing in batches, asking
> where uncertain, tracking coverage, and covering entities/relationships/terms/
> rules across every table — use the **`semantic-discovery`** skill instead. The
> mapping below is the one-shot reference it builds on.

Turn a profile report into governed drafts:

- **table → `entity`** — with `source_mappings: [{ platform: databricks, ref:
  <catalog.schema.table> }]`. Skip staging/temp/`_bak` tables and pure fact tables
  that aren't business entities.
- **column → `business_term`** (an attribute) — write a definition from the column
  name + its `comment` + sample values. Use the profile's `role`:
  - `dimension` → add a **`values:`** set from the column's profiled values, and
    **canonicalize aliases** (e.g. value `us-east-1` with `aliases: ["North
    Virginia", "N. Virginia"]`; value `EMEA` with `aliases: ["Europe, Middle East &
    Africa"]`). Only include values you're confident about.
  - `measure` (numeric) → note it as a metric candidate in the definition.
  - `key` → note it as a join key.
- **foreign keys / shared keys → `relationship`** between the entity tables.
- Classify every object's KG `kind`; everything `status: draft` with
  `provenance: [{ source: "databricks:<catalog.schema.table>", ref: "profiled" }]`.

**Ask, don't invent** a definition or a value's canonical meaning when the profile
is ambiguous — put it in your clarifying questions. Then `registry validate`.

## Guardrails (do not violate)

- Everything you author is `status: draft` with `provenance`. Never `approved`.
- Never run `registry publish`; never commit to `main`.
- **Ask, don't invent.** If the transcript doesn't state an owner, a boundary, or
  the nature of a constraint, leave the field blank and put it in your questions —
  do not guess a plausible value. A confident wrong definition is the failure mode
  this whole system exists to prevent.

## Worked example (RCF / URCF)

From a supply-chain workshop transcript containing *"RCF is constrained because of
supply, URCF is what we could sell if supply weren't the limit; the supply-chain
manager looks at the gap to see achievable vs potential revenue"*, draft:

- `entity.supply_constraint` — the limiting factor (draft; ask: manufacturing
  capacity, allocation, or both?).
- `term.urcf` — "Unconstrained Revenue Forecast": potential revenue if supply were
  unlimited. counter_examples: "ignores supply limits". provenance quote attached.
- `term.rcf` — "Constrained Revenue Forecast": achievable revenue given supply
  limits. counter_examples: "excludes demand that can't be met due to supply — that
  gap is URCF − RCF". references: `[term.urcf, entity.supply_constraint]`.
- `rel.constrained_by` — a **relationship** capturing the graph edge the
  conversation implies: `relation: { subject: entity.rcf_driver…, object:
  entity.supply_constraint, cardinality: many_to_one }` (or, for a fuller
  supply-chain transcript, `rel.supplies` supplier→product, `rel.sources_from`
  franchise→supplier). Ask when cardinality/direction isn't stated.

Then: `registry validate`, `registry plan`, summarize, list questions ("Who owns
RCF/URCF? Is the constraint manufacturing or allocation? Is a product supplied by
one supplier or many?"), open a PR. Leave the approval to the steward.
