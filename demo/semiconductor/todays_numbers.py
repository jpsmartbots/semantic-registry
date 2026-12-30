#!/usr/bin/env python3
"""Run every governed metric's SQL against the demo warehouse and print today's numbers."""
import glob
import sys

import duckdb
import yaml

reg, db = sys.argv[1], sys.argv[2]
con = duckdb.connect(":memory:")
con.execute(f"ATTACH '{db}' AS workspace (READ_ONLY)")
T = "workspace.scm"
objects = {}
for path in glob.glob(f"{reg}/domains/*/*/*.yaml"):
    with open(path) as f:
        o = yaml.safe_load(f)
    objects[o["id"]] = o


def fmt(v) -> str:
    v = float(v)
    if abs(v) >= 100_000:
        return f"${v / 1e6:,.1f}M"
    return f"{v:.1%}" if 0 < abs(v) <= 1.5 else f"{v:,.0f}"


def show(label, sql):
    try:
        text = fmt(con.execute(sql).fetchone()[0])
    except Exception as e:  # noqa: BLE001
        text = f"ERROR {e}"
    print(f"  {label:58} {text}")


q = con.execute(f"SELECT fiscal_quarter_id, start_date, end_date FROM {T}.fiscal_quarters WHERE CURRENT_DATE BETWEEN start_date AND end_date").fetchone()
print(f"\nCurrent fiscal quarter: {q[0]}  ({q[1]} to {q[2]})")

IN_Q = f"JOIN {T}.fiscal_quarters q ON CURRENT_DATE BETWEEN q.start_date AND q.end_date AND i.invoice_date BETWEEN q.start_date AND q.end_date"
PLAN = f"(SELECT SUM(p.plan_amount) FROM {T}.revenue_plan p JOIN {T}.fiscal_quarters q ON q.fiscal_quarter_id = p.fiscal_quarter_id AND CURRENT_DATE BETWEEN q.start_date AND q.end_date WHERE p.plan_version_cd = 'AOP')"
BILLED = f"(SELECT SUM(i.amount) FROM {T}.invoices i {IN_Q})"
print("\nWithout the definitions (what a query written from the table names returns)")
show("coverage, counting billed revenue only", f"SELECT {BILLED} / {PLAN}")
show("coverage, counting every open order", f"SELECT ({BILLED} + (SELECT SUM(amount) FROM {T}.order_lines WHERE line_status_cd = 'OPN')) / {PLAN}")
show("coverage, using the calendar quarter", f"SELECT ((SELECT SUM(amount) FROM {T}.invoices WHERE invoice_date >= date_trunc('quarter', CURRENT_DATE)) "
     f"+ (SELECT SUM(amount) FROM {T}.order_lines WHERE line_status_cd = 'OPN' AND committed_date < date_trunc('quarter', CURRENT_DATE) + INTERVAL 3 MONTH)) / {PLAN}")
show("coverage, adding all three plan versions together", f"SELECT {BILLED} / (SELECT SUM(p.plan_amount) FROM {T}.revenue_plan p JOIN {T}.fiscal_quarters q ON q.fiscal_quarter_id = p.fiscal_quarter_id AND CURRENT_DATE BETWEEN q.start_date AND q.end_date)")

print("\nGoverned metrics")
for i in sorted(objects):
    o = objects[i]
    if o["type"] != "metric":
        continue
    sql = next((m["ref"] for m in o.get("source_mappings") or [] if m.get("platform") == "warehouse"), "")
    tag = f" v{o['version']}" + (" DRAFT" if o.get("status") == "draft" else "")
    show(f"{o['label']} ({o['domain']}){tag}", sql)

cov = objects["metric.quarter_coverage"]["source_mappings"][0]["ref"]
head = cov[:cov.rindex("SELECT")]
print("\nQuarter coverage by end market ($M)")
print(f"  {'End market':14}{'Plan':>7}{'Billed':>8}{'Backlog':>9}{'Covered':>9}{'Gap':>6}")
for r in con.execute(head + "SELECT end_market, SUM(amount) FILTER (WHERE bucket = 'PLAN') / 1e6, SUM(amount) FILTER (WHERE bucket = 'BILLED') / 1e6, "
                     "SUM(amount) FILTER (WHERE bucket = 'BACKLOG_DUE') / 1e6 FROM position GROUP BY ROLLUP (end_market) ORDER BY end_market IS NULL, 2 DESC").fetchall():
    name, plan, billed, backlog = r[0] or "Total", float(r[1]), float(r[2]), float(r[3])
    print(f"  {name:14}{plan:7.0f}{billed:8.0f}{backlog:9.0f}{(billed + backlog) / plan:9.0%}{plan - billed - backlog:6.0f}")
print("\nThe gap by end market and reason ($M)")
for r in con.execute(head + "SELECT end_market, reason, SUM(amount) / 1e6 FROM gap GROUP BY 1, 2 HAVING SUM(amount) <> 0 ORDER BY 1, 3 DESC").fetchall():
    print(f"  {r[0]:14}{r[1]:22}{float(r[2]):6.0f}")
print()
