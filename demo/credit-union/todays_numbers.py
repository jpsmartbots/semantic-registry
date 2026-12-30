#!/usr/bin/env python3
"""Run every governed metric's SQL against the demo warehouse and print today's numbers."""
import glob
import sys

import duckdb
import yaml

reg, db = sys.argv[1], sys.argv[2]
con = duckdb.connect(":memory:")
con.execute(f"ATTACH '{db}' AS workspace (READ_ONLY)")


def show(label, sql):
    try:
        v = con.execute(sql).fetchone()[0]
        v = float(v)
        text = f"{v:.1%}" if 0 < v < 1 else (f"{int(v):,}" if v == int(v) else f"{v:,.2f}")
    except Exception as e:  # noqa: BLE001
        text = f"ERROR {e}"
    print(f"  {label:44} {text}")


print("\nThe trap (what a naive query returns)")
show("members with status_cd = A", "SELECT COUNT(*) FROM workspace.acu.members WHERE status_cd = 'A'")
show("open accounts per member (naive depth)",
     "SELECT COUNT(*) * 1.0 / COUNT(DISTINCT member_id) FROM workspace.acu.accounts WHERE status_cd = 'OPEN'")

print("\nGoverned metrics")
for path in sorted(glob.glob(f"{reg}/domains/*/metrics/*.yaml")):
    with open(path) as f:
        o = yaml.safe_load(f)
    sql = next((m["ref"] for m in o.get("source_mappings") or [] if m.get("platform") == "warehouse"), "")
    if sql.lstrip().upper().startswith("SELECT"):
        show(o["label"] + (" (draft)" if o.get("status") == "draft" else ""), sql)

print("\nIndirect (dealer-acquired) members: governed only after SOP-LND-007 is ingested")
show("indirect members", "SELECT COUNT(*) FROM workspace.acu.members WHERE acq_channel_cd = 'IN'")
show("  with open membership (status A)",
     "SELECT COUNT(*) FROM workspace.acu.members WHERE acq_channel_cd = 'IN' AND status_cd = 'A'")
print()
