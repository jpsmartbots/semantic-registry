---
name: member-profile-report
description: >-
  Produce a member profile report for the credit union as a Word document or a
  slide deck, with every number taken from the member-registry connector. Use
  when the user asks for a member profile, membership report, board or
  leadership briefing, engagement summary, or "a report/deck/doc on our
  members".
---

# Member profile report

Build a short leadership report on the membership base. Every figure comes from
the `member-registry` connector, computed under its governed definition. The
report is only as good as that rule: no number without a governed object behind it.

## 1. Settle the format

If the user did not say, ask once: **slide deck** or **document**. Then use your
presentation or document capability to produce a real file (.pptx or .docx). If
neither is available, produce a formatted page instead and say so.

## 2. Gather the numbers

For each item, resolve the object with `metric` or `define`, build SQL only from
its `source_mappings` entry with `platform: warehouse` (a metric's `ref` is the
complete SELECT; a term's `ref` is a fragment to compose), and run it with
`query`, passing `derived_from`. Resolve coded values with `resolve_value`
(`field` is the term id). Use `neighborhood` for joins.

| Section | Governed objects | What to compute |
|---|---|---|
| Headline | `metric.open_memberships`, `metric.active_members`, `metric.primary_relationship_members`, `metric.pfi_rate`, `metric.households_served` | The five headline figures |
| Engagement funnel | same three counts | Open memberships → active → primary relationship, with the drop at each step |
| Segments | `term.active_member`, `term.life_stage`, `metric.average_product_depth` | Active members and average product depth by life stage (use the value-set labels, not the codes) |
| Relationship at risk | `term.direct_deposit_lapse`, home branch | Lapsed members in total and by home branch, highest first |
| Lending opportunity | `metric.lending_ready_households`, `term.lending_opportunity_tier` | Lending-ready households in total and by tier. State that it is a targeting rule, not a credit decision. |
| Digital | `metric.digital_adoption_rate` | Adoption rate |
| Deposits | `metric.total_deposit_balance` | Total member deposits |
| Indirect lending | `term.indirect_member`, `metric.indirect_conversion_rate` | Include only if these resolve. If they do not, leave the section out and list it under gaps. |

Keep a note of each object's label, definition, owner, status, version and SOP
source as you go; the appendix needs them.

## 3. Write it

Seven to nine slides, or two to three pages:

1. **Title** — "Member profile", the organisation name from the registry, today's date.
2. **Headline** — the five figures as large numbers.
3. **Engagement funnel** — a chart, with one sentence on the largest drop.
4. **Segments** — a chart of active members by life stage and a small table of product depth.
5. **Relationship at risk** — a bar chart of lapsed direct deposit by branch.
6. **Lending opportunity** — the count and a small chart by tier.
7. **Digital and deposits** — two figures with one sentence each.
8. **Indirect lending** — only if governed.
9. **How these numbers are defined** — a table: measure, definition in one line, owner, status, SOP.

Rules for the writing:

- State findings plainly and lead each slide or section with its conclusion.
- Observations must follow from the numbers on the page. Do not add benchmarks,
  causes or recommendations the data does not support.
- Mark any figure that rests on a `draft` object with "(draft definition)"
  wherever it appears, and say so in the appendix.
- End with **Gaps**: concepts the user asked for, or this skill lists, that did
  not resolve. Say they are not governed yet. Do not estimate them.
- Use plain colours and no logos.
