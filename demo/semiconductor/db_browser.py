#!/usr/bin/env python3
"""Open the demo warehouse in DuckDB's built-in browser, with the comparison queries ready.

    python db_browser.py <warehouse.duckdb> <registry-dir> [--no-open]

The warehouse is attached read-only as `workspace` (tables under workspace > scm).
Ready-made views are created under memory > demo: two plausible ways to count coverage
that give the wrong answer, and the governed definition read from the registry as it
stands when this starts.
"""
import glob
import sys
import time
import webbrowser

import duckdb
import yaml

db, reg = sys.argv[1], sys.argv[2]
T = "workspace.scm"
con = duckdb.connect(":memory:")
con.execute(f"ATTACH '{db}' AS workspace (READ_ONLY)")

coverage = None
for path in glob.glob(f"{reg}/domains/*/metrics/quarter_coverage.yaml"):
    with open(path) as fh:
        coverage = yaml.safe_load(fh)
governed = next(m["ref"] for m in coverage["source_mappings"] if m.get("platform") == "warehouse").strip().rstrip(";")
head = governed[:governed.rindex("SELECT")]  # the governed WITH clause: q, position, gap
label = f"Governed definition v{coverage['version']}" + (" (draft)" if coverage.get("status") != "approved" else "")

BASE = f"""WITH q AS (SELECT * FROM {T}.fiscal_quarters WHERE CURRENT_DATE BETWEEN start_date AND end_date),
     plan AS (SELECT SUM(p.plan_amount) AS amount FROM {T}.revenue_plan p JOIN q USING (fiscal_quarter_id) WHERE p.plan_version_cd = 'AOP'),
     billed AS (SELECT SUM(i.amount) AS amount FROM {T}.invoices i JOIN q ON i.invoice_date BETWEEN q.start_date AND q.end_date)"""
OPEN = f",\n     open_orders AS (SELECT SUM(amount) AS amount FROM {T}.order_lines WHERE line_status_cd = 'OPN')"
ROW = "round({n} / 1e6) AS counted_musd, round({d} / 1e6) AS plan_musd, round(100 * {n} / {d}) AS coverage_pct"

views = {
    "answer_1_billed_only": BASE + "\nSELECT 'Billed revenue only' AS method, " + ROW.format(n="billed.amount", d="plan.amount") + " FROM billed, plan",
    "answer_2_every_open_order": BASE + OPEN + "\nSELECT 'Billed plus every open order' AS method, "
                                 + ROW.format(n="(billed.amount + open_orders.amount)", d="plan.amount") + " FROM billed, plan, open_orders",
    "answer_3_governed_definition": head + f"SELECT '{label}' AS method, "
                                    + ROW.format(n="SUM(amount) FILTER (WHERE bucket IN ('BILLED', 'BACKLOG_DUE'))", d="SUM(amount) FILTER (WHERE bucket = 'PLAN')") + " FROM position",
    "governed_by_end_market": head + """SELECT COALESCE(end_market, 'Total') AS end_market,
       round(SUM(amount) FILTER (WHERE bucket = 'PLAN') / 1e6) AS plan_musd,
       round(SUM(amount) FILTER (WHERE bucket = 'BILLED') / 1e6) AS billed_musd,
       round(SUM(amount) FILTER (WHERE bucket = 'BACKLOG_DUE') / 1e6) AS backlog_due_musd,
       round(100 * SUM(amount) FILTER (WHERE bucket IN ('BILLED', 'BACKLOG_DUE')) / SUM(amount) FILTER (WHERE bucket = 'PLAN')) AS coverage_pct,
       round((SUM(amount) FILTER (WHERE bucket = 'PLAN') - SUM(amount) FILTER (WHERE bucket IN ('BILLED', 'BACKLOG_DUE'))) / 1e6) AS gap_musd
FROM position GROUP BY ROLLUP (end_market) ORDER BY end_market IS NULL, plan_musd DESC""",
    "governed_gap_by_reason": head + """SELECT end_market, reason, round(SUM(amount) / 1e6) AS gap_musd
FROM gap GROUP BY end_market, reason HAVING SUM(amount) <> 0 ORDER BY end_market, gap_musd DESC""",
}
con.execute("CREATE SCHEMA demo")
for name, sql in views.items():
    con.execute(f"CREATE VIEW demo.{name} AS {sql}")
con.execute("CREATE VIEW demo.answers_side_by_side AS SELECT * FROM demo.answer_1_billed_only UNION ALL "
            "SELECT * FROM demo.answer_2_every_open_order UNION ALL SELECT * FROM demo.answer_3_governed_definition")

print("\nThree ways to answer \"are we covered for the quarter?\"")
for method, counted, plan, pct in con.execute("SELECT * FROM demo.answers_side_by_side").fetchall():
    print(f"  {method:34} ${counted:,.0f}M of ${plan:,.0f}M   {pct:.0f}%")

con.execute("USE workspace.scm")
con.execute("INSTALL ui")
con.execute("LOAD ui")
print("\n" + con.execute("CALL start_ui_server()").fetchone()[0])
print("Tables: workspace > scm (14 tables).   Ready queries: memory > demo, or paste from db-queries.sql.   Ctrl+C to stop.")
if "--no-open" not in sys.argv:
    webbrowser.open("http://localhost:4213")
try:
    while True:
        time.sleep(3600)
except KeyboardInterrupt:
    pass
