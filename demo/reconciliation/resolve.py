#!/usr/bin/env python3
"""Hybrid run: rules first, an agent only on what the rules leave open.

    resolve.py [--model <name>]

1. Runs every governed rule through the context engine (no model).
2. Records the rules close on their own (matched, timing difference) are done.
3. Only the open breaks go to an agent, with each break's governed definition
   and a read-only query tool. It investigates and proposes a cause and an
   action per break. It changes nothing: a person decides.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import textwrap
import time

from smartbots_registry import ContextClient

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from recon import URL, binding, governed_rules  # noqa: E402
from llm_run import BLOCKED, DEMO  # noqa: E402

CLOSED_BY_RULE = {"rule.recon_matched", "rule.recon_timing_difference"}

PROMPT = """You are assisting a finance analyst at month-end close. Deterministic rules have already
reconciled the January 2026 card settlements (workspace.recon.card_settlements) to the general ledger
(workspace.recon.gl_entries, DuckDB). The breaks below are what the rules could classify but not explain.

For EACH break, investigate with the recon-registry `query` tool (read-only) and work out the most likely
cause. Look for evidence the rules do not use: the same amount or merchant under another reference, nearby
dates, the ledger description, the size and shape of an amount difference, reference numbers outside the
normal range. Say when the data does not support a conclusion. Do not write files and do not change data.

Reply with ONLY a JSON array, one object per break, in the order given:
[{"record_id": "...", "likely_cause": "<one sentence>", "evidence": "<the fact from the data that supports it>",
  "proposed_action": "<what the analyst should do>", "confidence": "high|medium|low"}]

--- OPEN BREAKS ---
"""


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model")
    args = ap.parse_args()

    t0 = time.perf_counter()
    with ContextClient(URL) as client:
        rules = governed_rules(client)
        if not rules:
            print("No reconciliation rules in the registry. Build them first (or run ./run.sh for the model-only path).")
            return 2
        closed, open_breaks = 0, []
        for rule in rules:
            res = client.query(binding(rule), derived_from=[rule["id"]], limit=1000)["result"]
            if not res.get("ok"):
                print(f"{rule['id']}: {res.get('error')}")
                return 1
            if rule["id"] in CLOSED_BY_RULE:
                closed += len(res["rows"])
                continue
            for row in res["rows"]:
                open_breaks.append({"rule": rule["id"], "outcome": rule["label"], "definition": rule["definition"],
                                    **dict(zip(res["columns"], row))})
    rules_ms = (time.perf_counter() - t0) * 1000
    total = closed + len(open_breaks)
    print(f"rules:  {closed} of {total} records closed with no model call ({rules_ms:.0f} ms)")
    print(f"agent:  {len(open_breaks)} open breaks handed over, each with its governed definition …\n", flush=True)

    cmd = ["claude", "-p", PROMPT + json.dumps(open_breaks, indent=1), "--output-format", "json",
           "--allowedTools", "mcp__recon-registry__query", "--disallowedTools", *BLOCKED]
    if args.model:
        cmd += ["--model", args.model]
    t1 = time.perf_counter()
    proc = subprocess.run(cmd, cwd=DEMO, capture_output=True, text=True)
    wall = time.perf_counter() - t1
    try:
        out = json.loads(proc.stdout)
        found = json.loads(re.search(r"\[.*\]", out.get("result") or "", re.S).group(0))
    except Exception:  # noqa: BLE001
        print(f"the agent run failed after {wall:.1f} s\n{(proc.stdout or proc.stderr)[-600:]}")
        return 1

    by_id = {b["record_id"]: b for b in open_breaks}
    for f in found:
        b = by_id.get(f.get("record_id"), {})
        print(f"{f.get('record_id')} · {b.get('outcome', '?')} · confidence {f.get('confidence')}")
        for key, label in (("likely_cause", "cause"), ("evidence", "evidence"), ("proposed_action", "action")):
            print(textwrap.fill(str(f.get(key, "")), width=110, initial_indent=f"   {label + ':':10}", subsequent_indent=" " * 13))
        print()
    log = os.path.join(DEMO, ".smartbots", "break-proposals.jsonl")
    os.makedirs(os.path.dirname(log), exist_ok=True)
    with open(log, "a", encoding="utf-8") as fh:
        for f in found:
            fh.write(json.dumps({"ts": time.strftime("%Y-%m-%dT%H:%M:%S"), "rule": by_id.get(f.get("record_id"), {}).get("rule"), **f}) + "\n")
    usage = out.get("usage") or {}
    print(f"{wall:.1f} s · model turns: {out.get('num_turns')} · output tokens: {usage.get('output_tokens', 0):,}"
          f" · cost reported by the CLI: ${out.get('total_cost_usd', 0):.2f}")
    print(f"the model looked at {len(open_breaks)} records, not {total}. Proposals only: nothing was changed. "
          f"Saved to .smartbots/break-proposals.jsonl")
    return 0


if __name__ == "__main__":
    sys.exit(main())
