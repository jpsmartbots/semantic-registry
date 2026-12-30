#!/usr/bin/env python3
"""Reconciliation at run time and at build time, both through the context engine.

    recon.py run [--check]     run time: execute every governed reconciliation rule. No model call.
    recon.py candidates        build time: propose join keys between the two sources and measure each one

Both talk to a running engine (`registry serve --query --db ...`) with ContextClient,
the same way a program talks to a cache: ask by id, get the governed object back.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time

from smartbots_registry import ContextClient

URL = os.environ.get("REGISTRY_URL", "http://127.0.0.1:7000")
HERE = os.path.dirname(os.path.abspath(__file__))
ORDER = ["matched", "amount_mismatch", "timing_difference", "missing_in_ledger", "ledger_without_settlement", "duplicate_posting"]


def binding(obj: dict) -> str | None:
    return next((m["ref"] for m in obj.get("source_mappings") or [] if m.get("platform") == "warehouse"), None)


def governed_rules(client: ContextClient) -> list[dict]:
    found = client.search("recon", types=["business_rule"], limit=50)["result"]["results"]
    ids = sorted((r["id"] for r in found if r["id"].startswith("rule.recon_")),
                 key=lambda i: ORDER.index(i[len("rule.recon_"):]) if i[len("rule.recon_"):] in ORDER else 99)
    return [client.define(i)["result"]["object"] for i in ids]


def run(check: bool, no_llm: bool = False) -> int:
    started = time.perf_counter()
    with ContextClient(URL) as client:
        version = client.health()["registry_version"]
        rules = governed_rules(client)
        if not rules:
            print("No reconciliation rules in the registry.")
            if no_llm:
                print("(The engine knows the two sources, but nobody has said how they reconcile.)")
                return 2
            print("Falling back to a model at run time.\n")
            sys.path.insert(0, HERE)
            import llm_run
            return llm_run.main()
        print(f"registry {version} · {len(rules)} governed rules · model calls: 0\n")
        got: dict[str, list[str]] = {}
        for rule in rules:
            sql = binding(rule)
            res = client.query(sql, derived_from=[rule["id"]], limit=1000)["result"]
            if not res.get("ok"):
                print(f"  {rule['label']:28} ERROR {res.get('error')}")
                return 1
            ids = [row[res["columns"].index("record_id")] for row in res["rows"]]
            got[rule["id"]] = ids
            flag = "  (draft)" if rule.get("status") == "draft" else ""
            shown = "" if rule["id"].endswith("_matched") else "  " + ", ".join(ids)
            print(f"  {rule['label']:28} {len(ids):>3}{shown}{flag}")
        rate = client.metric("match rate")["result"]
        if rate.get("found"):
            value = client.query(binding(rate["object"]), derived_from=[rate["object"]["id"]])["result"]["rows"][0][0]
            print(f"\n  {'Match rate':28} {float(value):.1%}")
    print(f"\n{(time.perf_counter() - started) * 1000:.0f} ms · every query is in .smartbots/serve-query-log.jsonl with the rule it came from")
    if not check:
        return 0
    expected = json.load(open(os.path.join(HERE, "expected.json")))
    bad = []
    for rule_id, want in expected.items():
        have = got.get(rule_id)
        ok = have is not None and (len(have) == want if isinstance(want, int) else sorted(have) == sorted(want))
        if not ok:
            bad.append(f"{rule_id}: expected {want}, got {have}")
    print("\nanswer key: " + ("all 12 exceptions and 51 matches reproduced" if not bad else "MISMATCH\n  " + "\n  ".join(bad)))
    return 1 if bad else 0


def candidates() -> int:
    """For every pair of text columns across the two sources, how many values on one side appear on the other."""
    with ContextClient(URL) as client:
        def q(sql: str) -> list[list[str]]:
            res = client.query(sql, limit=1000)["result"]
            if not res.get("ok"):
                raise SystemExit(res.get("error"))
            return res["rows"]

        cols = q("SELECT table_name, column_name FROM information_schema.columns WHERE table_catalog = 'workspace' "
                 "AND table_schema = 'recon' AND data_type = 'VARCHAR' ORDER BY table_name, ordinal_position")
        a = [c for t, c in cols if t == "card_settlements"]
        b = [c for t, c in cols if t == "gl_entries"]
        scored = []
        for ca in a:
            for cb in b:
                row = q(f"SELECT COUNT(*), COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM workspace.recon.gl_entries g "
                        f"WHERE g.{cb} = s.{ca})) FROM workspace.recon.card_settlements s")[0]
                scored.append((int(row[1]) / int(row[0]), ca, cb, int(row[1]), int(row[0])))
        print("candidate join keys, card_settlements -> gl_entries (share of settlements that find a ledger row)\n")
        for rate, ca, cb, hit, total in sorted(scored, reverse=True)[:6]:
            print(f"  {ca:18} = {cb:14} {rate:6.1%}   ({hit}/{total})")
    return 0


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("candidates")
    r = sub.add_parser("run")
    r.add_argument("--check", action="store_true")
    r.add_argument("--no-llm", action="store_true", help="with no rules in the registry, stop instead of asking a model")
    args = p.parse_args()
    sys.exit(candidates() if args.cmd == "candidates" else run(args.check, args.no_llm))
