---
name: governed-query
description: >-
  Answer data questions ("what is the recent revenue", "average transaction
  value", "how many active employees") through the semantic-registry MCP server:
  resolve the concept to its GOVERNED definition and physical binding, construct
  SQL only from that binding, execute via the registry's read-only query tool,
  and answer with the number plus the meaning it was computed under. Use whenever
  the user asks for a business number, metric value, or data lookup and the
  semantic-registry MCP tools are available.
---

# Governed query answering

Answer data questions **through meaning, not memory**. The `semantic-registry`
MCP server is the authority on what business concepts mean and how they bind to
the warehouse. Your job: resolve → bind → construct → execute → answer with
provenance. Never freestyle SQL against tables you looked up yourself.

## Procedure

1. **Resolve the concept.** Call `define` / `metric` (or `search` when unsure of
   the name) with the user's phrase ("recent revenue" → try `revenue`). If it
   resolves ambiguously, present the candidates and ask. If it doesn't resolve at
   all, **stop and say so** — the miss is logged as discovery feedback; do NOT
   invent a definition or guess a table.
2. **Get the binding.** The governed object's `binding` (view/source, measure
   `expr`, dimensions) is the ONLY source for table and expression names. No
   binding / empty `source_mappings` → the concept is governed language but not
   yet queryable: say exactly that.
3. **Canonicalize literals.** Any filter value the user gave ("North Virginia",
   "FT") goes through `resolve_value` first; use the canonical value in SQL.
   Time phrases like "recent" must map to a real date/timestamp dimension on the
   bound view — if none exists, ask rather than assume.
4. **Construct the SQL** from the binding: measure expr + view/source + WHERE
   from canonicalized values. Keep it a single SELECT; the server enforces
   read-only + a row cap.
5. **Execute** with the `query` tool, passing `derived_from: [<object ids>]` for
   the audit trail. If the tool is absent or returns "execution disabled", the
   server was started without `--query`: give the user the constructed SQL and
   the exact enablement command instead of a number.
6. **Answer with provenance.** The number, the SQL you ran, the governed
   definition it implements, and its `status`/`version` — **flag clearly when
   the definition is `draft`** (an unratified meaning produced this number).
   Include relevant counter-examples when they change interpretation (e.g.
   "excludes contractors").

## Guardrails

- Meaning comes from the registry; SQL comes from bindings; values come from
  value sets. If any link is missing, surface the gap — that IS the answer.
- Read-only, always: never attempt DDL/DML (the server rejects it anyway).
- One question, one statement; keep row limits modest.
- Never present a draft-status number as authoritative without saying so.
