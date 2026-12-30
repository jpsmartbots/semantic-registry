---
name: governed-member-query
description: >-
  Answer questions about credit union members (active members, primary
  relationship, product depth, households, digital adoption, life stage,
  indirect members, any member count, rate or breakdown) through the
  member-registry connector. Use whenever the user asks for a member number,
  metric or segment and the member-registry tools are available.
---

# Governed member query

For every data question:
1. Resolve the concept with `define` or `metric` (use `search` if unsure of the name).
2. Build SQL only from the returned object's `source_mappings` entry with
   `platform: warehouse`. For a metric the `ref` is the complete governed SELECT.
   For a term it is a governed `FROM … WHERE …` fragment to compose.
3. Coded values go through `resolve_value` first; `field` is the governed term id
   (for example `term.life_stage`), not the column name.
4. Use `neighborhood` to find joins between entities. Never guess a join.
5. Run SQL only with the `query` tool, passing `derived_from` with the object ids used.
6. Answer with the number, the definition it was computed under, the owner, the
   status, and the SOP it came from. Say clearly when a definition is a draft.

If a concept does not resolve, stop and say it is not governed yet, and list the
closest governed concepts the engine suggested. Do not improvise a definition and
do not give a number.
