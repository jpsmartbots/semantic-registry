#!/usr/bin/env python3
"""Build the local demo warehouse for Calder Ridge Semiconductor (a fictional fabless chip company).

Everything is synthetic and generated from a fixed seed. The figures are built to match the
slide deck "Executive AI agents for semiconductor companies":

    approved plan $480M · billed $262M · backlog due this quarter $168M  -> 90% covered, $50M gap
    Mobile: plan $90M, 71% covered, $26M short ($14M waiting on wafers, $8M test yield, $4M not booked)
    billed only -> 55% · every open order -> 102%
    gross margin 50.6% · final test yield 93% (95% a week ago) · operating expense $2M over budget

Dates are offsets from the day you run it, and the story is always written into the fiscal
quarter that contains that day (fiscal year ends 31 January, so November to January is Q4).
Re-run on demo day so "this week" and "last 7 days" line up with CURRENT_DATE.

    python seed.py [outfile]        (default ~/calder.duckdb)

`registry serve --query --db <file>` attaches the file read-only as catalog `workspace`,
so tables are addressed as workspace.scm.<table>.
"""
from __future__ import annotations

import csv
import os
import random
import sys
import tempfile
from datetime import date, timedelta

import duckdb

OUT = os.path.expanduser(sys.argv[1] if len(sys.argv) > 1 else "~/calder.duckdb")
TODAY = date.today()
R = random.Random(20261222)
M = 1_000_000


# ------------------------------------------------------------------ fiscal calendar (year ends 31 Jan)
def quarter_of(d: date) -> tuple[int, int, date, date]:
    """fiscal year, quarter number, start, end. FY27 runs 1 Feb 2026 to 31 Jan 2027."""
    fy = d.year + 1 if d.month >= 2 else d.year
    qn = ((d.month - 2) % 12) // 3 + 1
    start_month = (2 + 3 * (qn - 1) - 1) % 12 + 1
    start_year = fy - 1 if start_month >= 2 else fy
    start = date(start_year, start_month, 1)
    nm, ny = (start_month + 3 - 1) % 12 + 1, start_year + (1 if start_month + 3 > 12 else 0)
    return fy, qn, start, date(ny, nm, 1) - timedelta(days=1)


def qid(fy: int, qn: int) -> str:
    return f"FY{fy % 100:02d}-Q{qn}"


FY, QN, QS, QE = quarter_of(TODAY)
CUR = qid(FY, QN)
PFY, PQN, PQS, PQE = quarter_of(QS - timedelta(days=1))
PREV = qid(PFY, PQN)
NFY, NQN, NQS, NQE = quarter_of(QE + timedelta(days=1))
NEXT = qid(NFY, NQN)
WEEK_START = max(QS, TODAY - timedelta(days=TODAY.weekday()))  # Monday of this week

fiscal_quarters = []
d = date(TODAY.year - 2, 2, 1)
while d < date(TODAY.year + 2, 2, 1):
    fy, qn, s, e = quarter_of(d)
    fiscal_quarters.append((qid(fy, qn), fy, f"Q{qn}", s, e))
    d = e + timedelta(days=1)

# ------------------------------------------------------------------ dimensions
END_MARKETS = [("AUT", "Automotive"), ("IND", "Industrial"), ("MOB", "Mobile"), ("IOT", "IoT")]
SITES = [
    ("FAB-HSN", "Hsinchu foundry partner", "FAB", "Taiwan"),
    ("FAB-DRS", "Dresden foundry partner", "FAB", "Germany"),
    ("OSAT-PNG", "Penang assembly and test", "OSAT", "Malaysia"),
    ("OSAT-KHH", "Kaohsiung assembly and test", "OSAT", "Taiwan"),
    ("OSAT-CLB", "Calamba assembly and test", "OSAT", "Philippines"),
]
# family id, name, end market, margin at standard cost, foundry, test site, average selling price
FAMILIES = [
    ("F-RA", "Radar and ADAS processors", "AUT", 0.56, "FAB-HSN", "OSAT-KHH", 14.00),
    ("F-PA", "Automotive power management", "AUT", 0.50, "FAB-DRS", "OSAT-CLB", 2.40),
    ("F-MC", "Industrial motor control", "IND", 0.52, "FAB-DRS", "OSAT-CLB", 3.10),
    ("F-DC", "Precision data converters", "IND", 0.60, "FAB-DRS", "OSAT-KHH", 6.50),
    ("F-RF", "RF front-end modules", "MOB", 0.38, "FAB-HSN", "OSAT-PNG", 1.10),
    ("F-PM", "Mobile power management", "MOB", 0.42, "FAB-HSN", "OSAT-PNG", 0.65),
    ("F-WM", "Wireless microcontrollers", "IOT", 0.47, "FAB-HSN", "OSAT-KHH", 1.80),
]
PARTS = {
    "F-RA": ["CR-RA7410", "CR-RA7420", "CR-RA7610"],
    "F-PA": ["CR-PA3105", "CR-PA3110", "CR-PA3240"],
    "F-MC": ["CR-MC2201", "CR-MC2204", "CR-MC2310"],
    "F-DC": ["CR-DC1808", "CR-DC1816", "CR-DC1924"],
    "F-RF": ["CR-RF5120", "CR-RF5140", "CR-RF5210"],
    "F-PM": ["CR-PM4302", "CR-PM4318"],
    "F-WM": ["CR-WM6001", "CR-WM6005", "CR-WM6100"],
}
HELD = {"F-RF": "CR-RF5120", "F-DC": "CR-DC1924"}  # parts with an open quality hold
LEAD_WEEKS = {"F-RA": 26, "F-PA": 18, "F-MC": 16, "F-DC": 20, "F-RF": 22, "F-PM": 18, "F-WM": 16}
CUSTOMERS = [
    ("C01", "Northfield Automotive Systems", "OEM", "Americas", "AUT"), ("C02", "Halden Drive Technologies", "OEM", "EMEA", "AUT"),
    ("C03", "Sakura Mobility Components", "OEM", "APAC", "AUT"), ("C04", "Bexley Motor Electronics", "OEM", "EMEA", "AUT"),
    ("C05", "Ironbridge Automation", "OEM", "EMEA", "IND"), ("C06", "Tallis Industrial Controls", "OEM", "Americas", "IND"),
    ("C07", "Meridian Instruments", "OEM", "APAC", "IND"), ("C08", "Lumenfold Devices", "OEM", "APAC", "MOB"),
    ("C09", "Orchard Handsets", "OEM", "APAC", "MOB"), ("C10", "Pinecrest Mobile", "OEM", "Americas", "MOB"),
    ("C11", "Wrenfield Connected Home", "OEM", "Americas", "IOT"), ("C12", "Tamsin Sensors", "OEM", "EMEA", "IOT"),
    ("C13", "Castellan Electronics Distribution", "DIST", "Americas", None), ("C14", "Eastgate Components Distribution", "DIST", "APAC", None),
    ("C15", "Harlow Manufacturing Services", "EMS", "APAC", None), ("C16", "Quay Street Assembly", "EMS", "EMEA", None),
]

# ------------------------------------------------------------------ the story, in $M per product family
#          plan billed backlog wafers yield credit later cancelled   (not yet booked = plan - the five before it)
STORY = {
    "F-RA": (130, 74, 49, 4, 0, 0, 8, 3),
    "F-PA": (80, 44, 31, 0, 0, 3, 4, 0),
    "F-MC": (70, 39, 26, 2, 0, 0, 4, 2),
    "F-DC": (50, 27, 18, 0, 3, 0, 2, 0),
    "F-RF": (55, 24, 11, 11, 8, 0, 3, 2),
    "F-PM": (35, 18, 11, 3, 0, 0, 1, 0),
    "F-WM": (60, 36, 22, 0, 0, 1, 3, 2),
}
BILLED_THIS_WEEK = {"F-RA": 3, "F-MC": 2, "F-PM": 1, "F-WM": 3}  # $9M billed since Monday
HELD_BACKLOG = {"F-RF": 6, "F-DC": 3}  # $9M of backlog due sits on parts under quality hold
COGS_QTD = 129_428_000  # 262 - 129.428 = 132.572 -> 50.6% gross margin
COGS_PREV_RATIO = 0.474


def split(total: int, avg: int) -> list[int]:
    """Random positive whole-dollar amounts that sum exactly to total."""
    if total <= 0:
        return []
    n = max(1, round(total / avg))
    w = [R.uniform(0.35, 2.4) for _ in range(n)]
    s = sum(w)
    out = [max(1, int(total * x / s)) for x in w]
    out[-1] += total - sum(out)
    return out


def between(a: date, b: date) -> date:
    return a if b <= a else a + timedelta(days=R.randint(0, (b - a).days))


def customer_for(market: str) -> str:
    pool = [c[0] for c in CUSTOMERS if c[4] == market] * 3 + [c[0] for c in CUSTOMERS if c[4] is None]
    return R.choice(pool)


FAM = {f[0]: f for f in FAMILIES}
order_lines: list[tuple] = []
invoices: list[tuple] = []


def add_line(fam: str, part: str | None, amount: int, status: str, requested: date, committed: date, *, hold: str = "NONE",
             delay: str | None = None, invoice_date: date | None = None, cost_ratio: float | None = None) -> None:
    f = FAM[fam]
    part = part or R.choice(PARTS[fam])
    n = len(order_lines) + 1
    lid, cust = f"OL-{n:06d}", customer_for(f[2])
    qty = max(1, round(amount / f[6]))
    booked = requested - timedelta(days=R.randint(30, 140))
    order_lines.append((lid, f"SO-{100000 + n // 2}", cust, part, booked, requested, committed, qty, amount, status, hold, delay))
    if invoice_date:
        invoices.append([f"INV-{len(invoices) + 1:06d}", lid, cust, part, invoice_date, qty, amount, round(amount * cost_ratio)])


def billed_line(fam: str, amount: int, inv: date, cost_ratio: float) -> None:
    on_time = R.random() < 0.91
    committed = inv + timedelta(days=R.randint(0, 9)) if on_time else inv - timedelta(days=R.randint(1, 12))
    add_line(fam, None, amount, "SHP", committed - timedelta(days=R.randint(0, 14)), committed, invoice_date=inv, cost_ratio=cost_ratio)


for fam, (plan, billed, backlog, waf, yld, crh, later, cxl) in STORY.items():
    cost = 1 - FAM[fam][3]
    week = BILLED_THIS_WEEK.get(fam, 0)
    for a in split((billed - week) * M, 185_000):
        billed_line(fam, a, between(QS, max(QS, WEEK_START - timedelta(days=1))), cost)
    for a in split(week * M, 185_000):
        billed_line(fam, a, between(WEEK_START, TODAY), cost)

    held = HELD_BACKLOG.get(fam, 0)
    others = [p for p in PARTS[fam] if p != HELD.get(fam)]
    for part_pool, total in ((others, (backlog - held) * M), ([HELD.get(fam)], held * M)):
        for a in split(total, 180_000):
            late = R.random() < 0.12
            committed = between(QS, TODAY - timedelta(days=1)) if late else between(TODAY + timedelta(days=1), QE)
            requested = committed - timedelta(days=R.randint(0, 21))
            if R.random() < 0.06:
                requested = between(PQE - timedelta(days=20), PQE)
            add_line(fam, R.choice(part_pool), a, "OPN", requested, committed)
    for a in split(waf * M, 420_000):  # customer wanted it this quarter; supply moved it out
        add_line(fam, R.choice(others), a, "OPN", between(TODAY, QE), between(QE + timedelta(days=7), QE + timedelta(days=60)), delay="WAF")
    for a in split(yld * M, 420_000):
        add_line(fam, HELD.get(fam), a, "OPN", between(TODAY, QE), between(QE + timedelta(days=7), QE + timedelta(days=45)), delay="YLD")
    for a in split(crh * M, 300_000):
        c = between(TODAY + timedelta(days=1), QE)
        add_line(fam, None, a, "OPN", c - timedelta(days=R.randint(0, 10)), c, hold="CRH")
    for a in split(later * M, 250_000):
        r = between(NQS, NQS + timedelta(days=75))
        add_line(fam, None, a, "OPN", r, r + timedelta(days=R.randint(0, 7)))
    for a in split(cxl * M, 300_000):
        r = between(QS, QE)
        add_line(fam, None, a, "CXL", r, r)

    # previous quarter: fully shipped, close to plan
    for a in split(round(plan * 0.95 * 0.985 * M), 260_000):
        billed_line(fam, a, between(PQS, PQE), COGS_PREV_RATIO * (cost / 0.494))

# make quarter-to-date cost of goods exact
cur_inv = [i for i in invoices if QS <= i[4] <= QE]
scale = COGS_QTD / sum(i[7] for i in cur_inv)
for i in cur_inv:
    i[7] = round(i[7] * scale)
cur_inv[-1][7] += COGS_QTD - sum(i[7] for i in cur_inv)

revenue_plan = []
for fam, row in STORY.items():
    plan = row[0]
    for q, k in ((PREV, 0.95), (CUR, 1.0), (NEXT, 1.03)):
        revenue_plan.append((q, fam, "AOP", round(plan * k * M)))
        revenue_plan.append((q, fam, "STR", round(plan * k * 1.06 * M)))
        revenue_plan.append((q, fam, "FCS", round(plan * k * 0.965 * M)))

parts = []
for fam, plist in PARTS.items():
    f = FAM[fam]
    for i, p in enumerate(plist):
        parts.append((p, f"{f[1]} {p[-4:]}", fam, round(f[6] * (0.9 + 0.1 * i), 2), LEAD_WEEKS[fam] + 2 * i, f[4], f[5],
                      "NPI" if p.endswith(("10", "24")) and i == len(plist) - 1 else "ACT"))

# ------------------------------------------------------------------ final test: 93.0% last 7 days, 95.0% the 7 before
test_lots: list[list] = []
TESTED_AT = {s: [p for p in parts if p[6] == s] for s in ("OSAT-PNG", "OSAT-KHH", "OSAT-CLB")}


def test_window(first: date, last: date, lots: dict[str, int], yields: dict[str, float]) -> None:
    for site, n in lots.items():
        rows = []
        for _ in range(n):
            part = R.choice(TESTED_AT[site])
            if site == "OSAT-PNG" and yields[site] < 0.9:
                part = next(p for p in TESTED_AT[site] if p[0] == "CR-RF5120") if R.random() < 0.7 else part
            rows.append([f"TL-{len(test_lots) + len(rows) + 1:06d}", part[0], site, between(first, last), 5000, 0])
        want = round(n * 5000 * yields[site])
        base = [int(5000 * yields[site] + R.randint(-90, 90)) for _ in rows]
        short = want - sum(base)
        base = [b + short // n + (1 if i < short % n else 0) for i, b in enumerate(base)]
        for r, p in zip(rows, base):
            r[5] = p
        test_lots.extend(rows)


test_window(TODAY - timedelta(days=6), TODAY, {"OSAT-PNG": 120, "OSAT-KHH": 160, "OSAT-CLB": 120},
            {"OSAT-PNG": 0.86, "OSAT-KHH": 0.96, "OSAT-CLB": 0.96})  # (120*.86 + 280*.96) / 400 = 0.930
test_window(TODAY - timedelta(days=13), TODAY - timedelta(days=7), {"OSAT-PNG": 120, "OSAT-KHH": 160, "OSAT-CLB": 120},
            {"OSAT-PNG": 0.95, "OSAT-KHH": 0.95, "OSAT-CLB": 0.95})
if TODAY - timedelta(days=14) >= PQS:
    test_window(PQS, TODAY - timedelta(days=14), {"OSAT-PNG": 700, "OSAT-KHH": 900, "OSAT-CLB": 700},
                {"OSAT-PNG": 0.951, "OSAT-KHH": 0.956, "OSAT-CLB": 0.953})

quality_holds = [
    ("QH-0041", "CR-RF5120", "OSAT-PNG", TODAY - timedelta(days=5), None, "YLD", 420_000, "Final test yield below 90% on three consecutive lots"),
    ("QH-0040", "CR-DC1924", "OSAT-KHH", TODAY - timedelta(days=9), None, "REL", 38_000, "Reliability monitor failure under review"),
    ("QH-0039", "CR-PA3110", "OSAT-CLB", TODAY - timedelta(days=31), TODAY - timedelta(days=24), "VIS", 60_000, "Lead coplanarity, sorted and released"),
    ("QH-0038", "CR-WM6005", "OSAT-KHH", TODAY - timedelta(days=47), TODAY - timedelta(days=40), "YLD", 110_000, "Probe card issue, retested and released"),
    ("QH-0037", "CR-MC2204", "OSAT-CLB", TODAY - timedelta(days=66), TODAY - timedelta(days=58), "DOC", 25_000, "Missing certificate of conformance"),
]

wafer_starts = []
for week in range(16, 0, -1):
    start = TODAY - timedelta(days=7 * week - R.randint(0, 4))
    for p in parts:
        lots = R.randint(1, 3)
        if p[2] == "F-RF" and week <= 8:  # the foundry cut RF allocation eight weeks ago
            lots = 1 if R.random() < 0.6 else 0
        if lots:
            wafer_starts.append((f"WS-{len(wafer_starts) + 1:05d}", p[0], p[5], start, lots * 25, start + timedelta(weeks=p[4] - 6)))

# ------------------------------------------------------------------ operating expense: $2.0M over budget quarter to date
OPEX = [  # function, cost centre, category, budget, actual ($M), note
    ("RND", "CC-410 Design engineering", "Headcount", 38.0, 37.8, None),
    ("RND", "CC-420 Product engineering", "Mask sets and tape-out", 6.0, 8.6, "Second mask set for the RF5 tape-out, committed last quarter"),
    ("RND", "CC-430 Design tools", "EDA licences", 5.5, 5.5, None),
    ("SGA", "CC-510 Sales", "Headcount", 14.0, 13.8, None),
    ("SGA", "CC-520 Sales", "Travel", 1.2, 1.1, None),
    ("SGA", "CC-530 Marketing", "Programmes", 2.0, 2.0, None),
    ("OPS", "CC-610 Logistics", "Freight", 3.0, 2.9, None),
    ("OPS", "CC-620 Facilities", "Facilities", 2.3, 2.3, None),
]
opex_lines = [(CUR, fn, cc, cat, round(b * M), round(a * M), note) for fn, cc, cat, b, a, note in OPEX]
opex_lines += [(PREV, fn, cc, cat, round(b * 1.6 * M), round(b * 1.6 * M * R.uniform(0.985, 1.0)), None) for fn, cc, cat, b, a, note in OPEX]

# ------------------------------------------------------------------ what the daily email stored on previous mornings
by_day: dict[date, int] = {}
for i in cur_inv:
    by_day[i[4]] = by_day.get(i[4], 0) + i[6]
snapshots = []
LAST_SUNDAY = WEEK_START - timedelta(days=1)
for ago in range(21, 0, -1):
    day = TODAY - timedelta(days=ago)
    if day < QS:
        continue
    snapshots.append((day, "metric.billed_revenue", sum(v for k, v in by_day.items() if k <= day)))
    snapshots.append((day, "metric.quarter_coverage", round(0.886 - 0.004 * (ago - 1), 4)))
    gm = 0.524 if day <= LAST_SUNDAY else round(0.524 - 0.015 * (day - LAST_SUNDAY).days / max(1, (TODAY - LAST_SUNDAY).days), 4)
    snapshots.append((day, "metric.gross_margin", gm))
    snapshots.append((day, "metric.final_test_yield", 0.95 if ago >= 7 else round(0.95 - 0.02 * (7 - ago) / 7, 4)))

# ------------------------------------------------------------------ load
if os.path.exists(OUT):
    os.remove(OUT)
con = duckdb.connect(OUT)
con.execute("CREATE SCHEMA scm")
DDL = {
    "fiscal_quarters": "fiscal_quarter_id VARCHAR PRIMARY KEY, fiscal_year INTEGER, quarter_cd VARCHAR, start_date DATE, end_date DATE",
    "end_markets": "end_market_cd VARCHAR PRIMARY KEY, end_market_name VARCHAR",
    "sites": "site_id VARCHAR PRIMARY KEY, site_name VARCHAR, site_type_cd VARCHAR, country VARCHAR",
    "product_families": "family_id VARCHAR PRIMARY KEY, family_name VARCHAR, end_market_cd VARCHAR",
    "parts": "part_number VARCHAR PRIMARY KEY, part_description VARCHAR, family_id VARCHAR, list_price DECIMAL(10,2), "
             "lead_time_weeks INTEGER, foundry_site_id VARCHAR, test_site_id VARCHAR, lifecycle_cd VARCHAR",
    "customers": "customer_id VARCHAR PRIMARY KEY, customer_name VARCHAR, customer_type_cd VARCHAR, region VARCHAR",
    "revenue_plan": "fiscal_quarter_id VARCHAR, family_id VARCHAR, plan_version_cd VARCHAR, plan_amount DECIMAL(14,0)",
    "order_lines": "order_line_id VARCHAR PRIMARY KEY, order_number VARCHAR, customer_id VARCHAR, part_number VARCHAR, booked_date DATE, "
                   "requested_date DATE, committed_date DATE, quantity BIGINT, amount DECIMAL(14,0), line_status_cd VARCHAR, "
                   "hold_cd VARCHAR, delay_reason_cd VARCHAR",
    "invoices": "invoice_id VARCHAR PRIMARY KEY, order_line_id VARCHAR, customer_id VARCHAR, part_number VARCHAR, invoice_date DATE, "
                "quantity BIGINT, amount DECIMAL(14,0), standard_cost_amount DECIMAL(14,0)",
    "wafer_starts": "wafer_start_id VARCHAR PRIMARY KEY, part_number VARCHAR, site_id VARCHAR, start_date DATE, wafers INTEGER, expected_out_date DATE",
    "test_lots": "test_lot_id VARCHAR PRIMARY KEY, part_number VARCHAR, site_id VARCHAR, test_date DATE, units_tested INTEGER, units_passed INTEGER",
    "quality_holds": "hold_id VARCHAR PRIMARY KEY, part_number VARCHAR, site_id VARCHAR, opened_date DATE, released_date DATE, "
                     "reason_cd VARCHAR, units_on_hold INTEGER, description VARCHAR",
    "opex_lines": "fiscal_quarter_id VARCHAR, function_cd VARCHAR, cost_centre VARCHAR, category VARCHAR, budget_qtd DECIMAL(14,0), "
                  "actual_qtd DECIMAL(14,0), variance_note VARCHAR",
    "kpi_daily_snapshot": "snapshot_date DATE, metric_id VARCHAR, metric_value DOUBLE",
}
ROWS = {
    "fiscal_quarters": fiscal_quarters, "end_markets": END_MARKETS, "sites": SITES,
    "product_families": [(f[0], f[1], f[2]) for f in FAMILIES], "parts": parts, "customers": [c[:4] for c in CUSTOMERS],
    "revenue_plan": revenue_plan, "order_lines": order_lines, "invoices": invoices, "wafer_starts": wafer_starts,
    "test_lots": test_lots, "quality_holds": quality_holds, "opex_lines": opex_lines, "kpi_daily_snapshot": snapshots,
}
with tempfile.TemporaryDirectory() as tmp:
    for table, ddl in DDL.items():
        con.execute(f"CREATE TABLE scm.{table} ({ddl})")
        path = os.path.join(tmp, f"{table}.csv")
        with open(path, "w", newline="") as fh:
            csv.writer(fh).writerows([["" if v is None else v for v in row] for row in ROWS[table]])
        con.execute(f"COPY scm.{table} FROM '{path}' (HEADER false, NULLSTR '')")
con.close()

print(f"built {OUT} (as of {TODAY}, current fiscal quarter {CUR} {QS} to {QE}): "
      + ", ".join(f"{t} {len(r):,}" for t, r in ROWS.items()))
