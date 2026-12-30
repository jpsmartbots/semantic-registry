#!/usr/bin/env python3
"""The same reconciliation with the reasoning done at run time, for comparison.

    llm_run.py [--model <name>]

Gives a model what the build step gets (the SOP and a read-only query tool) and
asks for the exceptions directly, every run. It cannot read the registry's rules
or write files: only the `query` tool is allowed. Prints wall time, turns, tokens
and cost as reported by the Claude Code CLI, and checks the answer key.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
DEMO = os.path.expanduser("~/recon-demo")
OUTCOMES = ["amount_mismatch", "timing_difference", "missing_in_ledger", "ledger_without_settlement", "duplicate_posting"]
BLOCKED = ["Read", "Edit", "Write", "Bash", "Glob", "Grep", "Agent", "Task", "WebFetch", "WebSearch", "NotebookEdit",
           *[f"mcp__recon-registry__{t}" for t in ("define", "search", "metric", "neighborhood", "bootstrap", "resolve_value", "manifest")]]

PROMPT = """Reconcile the January 2026 card settlements to the general ledger, following the procedure below.
The tables are workspace.recon.card_settlements and workspace.recon.gl_entries (DuckDB). Use only the
recon-registry `query` tool to look at the data. Do not write any files.

When you are done, reply with ONLY a JSON object, no prose, in this shape:
{"matched": <number of matched settlements>,
 "amount_mismatch": [<transaction_id>, ...], "timing_difference": [<transaction_id>, ...],
 "missing_in_ledger": [<transaction_id>, ...], "ledger_without_settlement": [<entry_id>, ...],
 "duplicate_posting": [<entry_id>, ...]}

--- PROCEDURE ---
"""


def main(model: str | None = None) -> int:
    sop = open(os.path.join(HERE, "sops", "SOP-FIN-012-card-settlement-reconciliation.md")).read()
    cmd = ["claude", "-p", PROMPT + sop, "--output-format", "json",
           "--allowedTools", "mcp__recon-registry__query", "--disallowedTools", *BLOCKED]
    if model:
        cmd += ["--model", model]
    print("model at run time: reading the procedure and querying the data …", flush=True)
    started = time.perf_counter()
    proc = subprocess.run(cmd, cwd=DEMO, capture_output=True, text=True)
    wall = time.perf_counter() - started
    try:
        out = json.loads(proc.stdout)
    except json.JSONDecodeError:
        print(f"the model run failed after {wall:.1f} s\n{(proc.stdout or proc.stderr)[-600:]}")
        return 1
    if out.get("is_error"):
        print(f"the model run failed after {wall:.1f} s: {str(out.get('result'))[:400]}")
        return 1
    m = re.search(r"\{.*\}", out.get("result") or "", re.S)
    try:
        got = json.loads(m.group(0)) if m else None
    except json.JSONDecodeError:
        got = None
    usage = out.get("usage") or {}
    tokens_in = sum(usage.get(k) or 0 for k in ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"))
    print()
    if got is None:
        print("  the model did not return the requested JSON:\n  " + (out.get("result") or "")[:400])
    else:
        print(f"  {'Matched':28} {got.get('matched')}")
        for k in OUTCOMES:
            ids = got.get(k) or []
            print(f"  {k.replace('_', ' ').capitalize():28} {len(ids):>3}  {', '.join(map(str, ids))}")
    print(f"\n{wall:.1f} s · model turns: {out.get('num_turns')} · tokens in/out: {tokens_in:,}/{usage.get('output_tokens', 0):,}"
          f" · cost reported by the CLI: ${out.get('total_cost_usd', 0):.2f}")
    if got is None:
        return 1
    expected = json.load(open(os.path.join(HERE, "expected.json")))
    bad = []
    if got.get("matched") != expected["rule.recon_matched"]:
        bad.append(f"matched: expected {expected['rule.recon_matched']}, got {got.get('matched')}")
    for k in OUTCOMES:
        want, have = sorted(expected[f"rule.recon_{k}"]), sorted(map(str, got.get(k) or []))
        if want != have:
            bad.append(f"{k}: expected {want}, got {have}")
    print("answer key: " + ("all 12 exceptions and 51 matches reproduced" if not bad else "DIFFERS\n  " + "\n  ".join(bad)))
    return 1 if bad else 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--model")
    sys.exit(main(ap.parse_args().model))
