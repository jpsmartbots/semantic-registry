#!/usr/bin/env python3
"""Build the local demo warehouse for Aldermoor Credit Union (a fictional credit union).

Everything is synthetic and generated from a fixed seed, so the same run date gives
the same numbers. Dates are offsets from the day you run it: re-run on demo day so
"last 90 days" windows line up with CURRENT_DATE.

    python seed.py [outfile]        (default ~/aldermoor.duckdb)

`registry serve --query --db <file>` attaches the file read-only as catalog
`workspace`, so tables are addressed as workspace.acu.<table>.
"""
from __future__ import annotations

import csv
import os
import random
import sys
import tempfile
from datetime import date, timedelta

import duckdb

OUT = os.path.expanduser(sys.argv[1] if len(sys.argv) > 1 else "~/aldermoor.duckdb")
TODAY = date.today()
R = random.Random(20261203)
N_MEMBERS = 5000

BRANCHES = [
    ("B01", "Harbor Street", "Coastal"), ("B02", "Pine Landing", "Coastal"), ("B03", "Marsh Point", "Coastal"),
    ("B04", "Union Square", "Metro"), ("B05", "Eastgate", "Metro"), ("B06", "Riverside Commons", "Metro"),
    ("B07", "Oak Hollow", "Valley"), ("B08", "Mill Creek", "Valley"),
]
DEALERS = [
    ("D01", "Bayline Motors", "Coastal"), ("D02", "Summit Auto Group", "Metro"), ("D03", "Crestview Toyota", "Metro"),
    ("D04", "Harborview Ford", "Coastal"), ("D05", "Valley Pre-Owned", "Valley"), ("D06", "Northgate Honda", "Metro"),
    ("D07", "Mill Creek Chevrolet", "Valley"), ("D08", "Tidemark Auto Sales", "Coastal"), ("D09", "Eastgate Nissan", "Metro"),
    ("D10", "Oak Hollow Motors", "Valley"),
]
# code, name, family, type (DEP/LN), is_membership_share
PRODUCTS = [
    ("S01", "Membership Share Savings", "SAV", "DEP", True),
    ("S10", "High-Yield Savings", "SAV", "DEP", False),
    ("C01", "Free Checking", "CHK", "DEP", False),
    ("C02", "Rewards Checking", "CHK", "DEP", False),
    ("M01", "Money Market", "MMA", "DEP", False),
    ("T12", "12-Month Certificate", "CD", "DEP", False),
    ("T24", "24-Month Certificate", "CD", "DEP", False),
    ("V01", "Platinum Visa", "CC", "LN", False),
    ("A01", "New Auto Loan", "AUT", "LN", False),
    ("A02", "Used Auto Loan", "AUT", "LN", False),
    ("P01", "Personal Loan", "PER", "LN", False),
    ("H01", "Home Equity Line", "HEL", "LN", False),
    ("R01", "First Mortgage", "MTG", "LN", False),
]
FIRST = ["James", "Maria", "Robert", "Linda", "Michael", "Patricia", "David", "Jennifer", "William", "Elizabeth", "Carlos",
         "Aisha", "Daniel", "Susan", "Kevin", "Nancy", "Brian", "Karen", "Anthony", "Lisa", "Marcus", "Priya", "Thomas",
         "Angela", "Jose", "Hannah", "Andre", "Emily", "Samuel", "Olivia", "Tyrone", "Grace", "Victor", "Chloe", "Ethan", "Nora"]
LAST = ["Smith", "Johnson", "Williams", "Brown", "Jones", "Garcia", "Miller", "Davis", "Rodriguez", "Martinez", "Hernandez",
        "Lopez", "Wilson", "Anderson", "Thomas", "Taylor", "Moore", "Jackson", "Martin", "Lee", "Perez", "Thompson", "White",
        "Harris", "Clark", "Lewis", "Robinson", "Walker", "Young", "Allen", "King", "Wright", "Scott", "Nguyen", "Hill", "Flores"]

# archetype -> share of non-indirect members. Archetypes are NOT stored: they only drive behaviour.
ARCHETYPES = [("pfi", 0.30), ("engaged", 0.22), ("light", 0.11), ("stale", 0.13), ("dd_lapsed", 0.05),
              ("dormant", 0.07), ("closed", 0.09), ("restricted", 0.015), ("charged_off", 0.015)]
STATUS = {"pfi": "A", "engaged": "A", "light": "A", "stale": "A", "dd_lapsed": "A", "indirect_only": "A",
          "dormant": "D", "closed": "C", "restricted": "R", "charged_off": "W"}


def pick(weighted):
    x, acc = R.random(), 0.0
    for v, w in weighted:
        acc += w
        if x < acc:
            return v
    return weighted[-1][0]


def life_stage(age):
    return "SO" if age < 30 else "BL" if age < 45 else "ES" if age < 60 else "RT"


def d(days_ago):
    return TODAY - timedelta(days=days_ago)


members, households, accounts, loans, txns, logins = [], [], [], [], [], []
acct_seq = txn_seq = 0


def add_account(member_id, code, opened_days_ago, balance, status="OPEN", joint=None, closed_days_ago=None):
    global acct_seq
    acct_seq += 1
    aid = f"AC{acct_seq:07d}"
    avg = round(balance * R.uniform(0.82, 1.12), 2) if status == "OPEN" else 0.0
    accounts.append((aid, member_id, joint, code, d(opened_days_ago), d(closed_days_ago) if closed_days_ago else None,
                     status, round(balance, 2), avg))
    return aid


def add_txn(aid, days_ago, ttype, amount, who, channel):
    global txn_seq
    txn_seq += 1
    txns.append((f"T{txn_seq:08d}", aid, d(days_ago), ttype, round(amount, 2), who, channel))


def spread(n, lo, hi):
    """n day-offsets between lo and hi days ago (inclusive)."""
    return [R.randint(lo, hi) for _ in range(n)]


hh_seq = 0
last_household = None
for i in range(1, N_MEMBERS + 1):
    mid = f"M{i:06d}"
    indirect = R.random() < 0.115
    if indirect:
        # joined through a dealer-originated auto loan; most never deepen the relationship
        arch = pick([("indirect_only", 0.72), ("engaged", 0.13), ("pfi", 0.09), ("closed", 0.06)])
        channel, dealer = "IN", R.choice(DEALERS)[0]
    else:
        arch = pick(ARCHETYPES)
        channel, dealer = pick([("BR", 0.46), ("ON", 0.27), ("SG", 0.17), ("RF", 0.10)]), None
    age = int(min(88, max(18, R.gauss(44, 16))))
    birth = d(age * 365 + R.randint(0, 364))
    tenure_days = R.randint(120, 365 * 22) if not indirect else R.randint(120, 365 * 5)
    # households: ~38% of members join the previous member's household
    if last_household and R.random() < 0.38:
        hh = last_household
    else:
        hh_seq += 1
        hh = f"H{hh_seq:06d}"
        households.append((hh, R.choice(BRANCHES)[2], f"{R.randint(23000, 23999)}"))
    last_household = hh
    branch = R.choice(BRANCHES)[0]
    members.append((mid, R.choice(FIRST), R.choice(LAST), birth, d(tenure_days), STATUS[arch], life_stage(age), hh,
                    branch, channel, dealer))

    closed = arch in ("closed", "charged_off")
    share_status = "CLSD" if closed else "DORM" if arch == "dormant" else "OPEN"
    share = add_account(mid, "S01", tenure_days, 0 if closed else R.uniform(5, 400), share_status,
                        closed_days_ago=R.randint(30, 700) if closed else None)
    if not closed:
        for q in range(2):  # quarterly dividend: system activity, never member-initiated
            add_txn(share, 20 + 91 * q + R.randint(0, 3), "DIV", R.uniform(0.02, 1.5), "S", "SYS")

    if indirect:
        loan_acct = add_account(mid, R.choice(["A01", "A02"]), tenure_days, R.uniform(6000, 34000),
                                "CLSD" if closed else "OPEN", closed_days_ago=R.randint(30, 400) if closed else None)
        loans.append((loan_acct, round(R.uniform(14000, 42000), 2), "I", dealer, 0 if R.random() < 0.93 else R.choice([34, 61, 95])))
        if not closed:
            for m in range(6):  # payment pulled from another bank: system-posted, not member-initiated
                add_txn(loan_acct, 8 + 30 * m + R.randint(0, 2), "LPE", R.uniform(310, 640), "S", "ACH")
    if arch in ("closed", "charged_off", "dormant", "restricted", "indirect_only"):
        continue

    # ---- deposit and lending products for banked archetypes
    chk = None
    if arch in ("pfi", "dd_lapsed") or (arch == "engaged" and R.random() < 0.85) or (arch in ("light", "stale") and R.random() < 0.45):
        joint = None
        if R.random() < 0.16 and i > 1 and members[-2][7] == hh:
            joint = members[-2][0]  # joint owner is another member of the same household
        chk = add_account(mid, R.choice(["C01", "C02"]), R.randint(60, tenure_days), R.uniform(150, 9000), joint=joint)
    p_extra = {"pfi": 1.0, "dd_lapsed": 0.75, "engaged": 0.65, "light": 0.3, "stale": 0.2}[arch]
    if R.random() < 0.34 * p_extra:
        add_account(mid, "S10", R.randint(40, tenure_days), R.uniform(800, 42000))
    if R.random() < 0.13 * p_extra:
        add_account(mid, "M01", R.randint(40, tenure_days), R.uniform(5000, 120000))
    if R.random() < 0.15 * p_extra:
        add_account(mid, R.choice(["T12", "T24"]), R.randint(30, 700), R.uniform(2000, 60000))
    if R.random() < 0.44 * p_extra:
        a = add_account(mid, "V01", R.randint(60, tenure_days), R.uniform(0, 7500))
        loans.append((a, round(R.uniform(2000, 15000), 2), "D", None, 0 if R.random() < 0.95 else R.choice([32, 64])))
    if not indirect and R.random() < 0.24 * p_extra:
        a = add_account(mid, R.choice(["A01", "A02"]), R.randint(60, 1500), R.uniform(4000, 36000))
        loans.append((a, round(R.uniform(9000, 45000), 2), "D", None, 0 if R.random() < 0.95 else R.choice([33, 67, 92])))
    if R.random() < 0.09 * p_extra:
        a = add_account(mid, "P01", R.randint(60, 1200), R.uniform(900, 14000))
        loans.append((a, round(R.uniform(2000, 20000), 2), "D", None, 0 if R.random() < 0.93 else R.choice([35, 70])))
    if age >= 30 and R.random() < 0.10 * p_extra:
        a = add_account(mid, "H01", R.randint(100, 2500), R.uniform(3000, 90000))
        loans.append((a, round(R.uniform(20000, 150000), 2), "D", None, 0))
    if age >= 28 and R.random() < 0.08 * p_extra:
        a = add_account(mid, "R01", R.randint(100, 4000), R.uniform(60000, 420000))
        loans.append((a, round(R.uniform(90000, 480000), 2), "D", None, 0 if R.random() < 0.98 else 31))

    # ---- transactions (last 180 days) and digital logins (last 60 days)
    spend = chk or share
    if arch == "pfi":
        pay = R.uniform(1250, 3600)
        for k in range(13):
            add_txn(chk, 3 + 14 * k + R.randint(0, 1), "DD", pay * R.uniform(0.97, 1.03), "M", "ACH")
        for off in spread(R.randint(60, 150), 0, 179):
            add_txn(chk, off, "POS", R.uniform(4, 180), "M", "CRD")
        for off in spread(R.randint(12, 34), 0, 179):
            add_txn(chk, off, "BP", R.uniform(35, 420), "M", "ONL")
        for off in spread(R.randint(3, 12), 0, 179):
            add_txn(chk, off, "ATM", R.choice([40, 60, 80, 100, 200]), "M", "ATM")
        p_login, intensity = 0.92, 0.55
    elif arch == "dd_lapsed":
        # payroll used to land here and stopped 5-8 weeks ago; card usage is winding down
        pay, stop = R.uniform(1250, 3600), R.randint(38, 58)
        for k in range(13):
            off = stop + 14 * k
            if off <= 179:
                add_txn(chk, off, "DD", pay * R.uniform(0.97, 1.03), "M", "ACH")
        for off in spread(R.randint(25, 70), stop - 10, 179):
            add_txn(chk, off, "POS", R.uniform(4, 180), "M", "CRD")
        for off in spread(R.randint(1, 4), 2, 34):
            add_txn(chk, off, "POS", R.uniform(4, 90), "M", "CRD")
        p_login, intensity = 0.6, 0.15
    elif arch == "engaged":
        for off in spread(R.randint(14, 60), 0, 179):
            add_txn(spend, off, R.choice(["POS", "POS", "POS", "XFR", "DEP"]) if chk else R.choice(["XFR", "DEP"]),
                    R.uniform(10, 600), "M", "CRD" if chk else "MOB")
        if chk and R.random() < 0.3:  # small, irregular deposits that do not meet the direct-deposit threshold
            for off in spread(R.randint(1, 3), 0, 60):
                add_txn(chk, off, "DD", R.uniform(60, 240), "M", "ACH")
        p_login, intensity = 0.7, 0.3
    elif arch == "light":
        for off in spread(R.randint(1, 4), 5, 88):
            add_txn(spend, off, R.choice(["XFR", "DEP", "ATM"]), R.uniform(20, 500), "M", R.choice(["BR", "MOB", "ATM"]))
        p_login, intensity = 0.3, 0.08
    else:  # stale: membership still open, last member-initiated activity is 3-6 months old
        for off in spread(R.randint(1, 3), 96, 179):
            add_txn(spend, off, R.choice(["XFR", "DEP", "POS"]), R.uniform(20, 300), "M", R.choice(["BR", "MOB", "CRD"]))
        if R.random() < 0.5:
            add_txn(spend, R.randint(3, 60), "FEE", R.uniform(2, 12), "S", "SYS")
        p_login, intensity = 0.07, 0.04

    if R.random() < p_login:
        platform = pick([("IOS", 0.48), ("AND", 0.32), ("WEB", 0.20)])
        for off in range(60):
            if R.random() < intensity:
                plat = platform if R.random() < 0.85 else R.choice(["IOS", "AND", "WEB"])
                logins.append((mid, d(off), plat, R.randint(1, 4)))

# ---------------------------------------------------------------- load
if os.path.exists(OUT):
    os.remove(OUT)
os.makedirs(os.path.dirname(OUT) or ".", exist_ok=True)
con = duckdb.connect(OUT)
con.execute("CREATE SCHEMA acu")
DDL = {
    "branches": "branch_id VARCHAR PRIMARY KEY, branch_name VARCHAR, region VARCHAR",
    "dealers": "dealer_id VARCHAR PRIMARY KEY, dealer_name VARCHAR, region VARCHAR",
    "products": "product_code VARCHAR PRIMARY KEY, product_name VARCHAR, product_family_cd VARCHAR, product_type_cd VARCHAR, is_membership_share BOOLEAN",
    "households": "household_id VARCHAR PRIMARY KEY, region VARCHAR, zip_code VARCHAR",
    "members": "member_id VARCHAR PRIMARY KEY, first_name VARCHAR, last_name VARCHAR, birth_date DATE, join_date DATE, status_cd VARCHAR, "
               "life_stage_cd VARCHAR, household_id VARCHAR, home_branch_id VARCHAR, acq_channel_cd VARCHAR, orig_dealer_id VARCHAR",
    "accounts": "account_id VARCHAR PRIMARY KEY, member_id VARCHAR, joint_member_id VARCHAR, product_code VARCHAR, open_date DATE, "
                "close_date DATE, status_cd VARCHAR, current_balance DECIMAL(14,2), avg_daily_balance_30d DECIMAL(14,2)",
    "loans": "account_id VARCHAR PRIMARY KEY, original_amount DECIMAL(14,2), orig_channel_cd VARCHAR, dealer_id VARCHAR, days_past_due INTEGER",
    "transactions": "txn_id VARCHAR PRIMARY KEY, account_id VARCHAR, txn_date DATE, txn_type_cd VARCHAR, amount DECIMAL(12,2), "
                    "initiated_by_cd VARCHAR, channel_cd VARCHAR",
    "digital_logins": "member_id VARCHAR, login_date DATE, platform_cd VARCHAR, session_count INTEGER",
}
ROWS = {"branches": BRANCHES, "dealers": DEALERS, "products": PRODUCTS, "households": households, "members": members,
        "accounts": accounts, "loans": loans, "transactions": txns, "digital_logins": logins}
with tempfile.TemporaryDirectory() as tmp:
    for table, ddl in DDL.items():
        con.execute(f"CREATE TABLE acu.{table} ({ddl})")
        path = os.path.join(tmp, f"{table}.csv")
        with open(path, "w", newline="") as fh:
            csv.writer(fh).writerows([["" if v is None else v for v in row] for row in ROWS[table]])
        con.execute(f"COPY acu.{table} FROM '{path}' (HEADER false, NULLSTR '')")
con.close()

print(f"built {OUT} (as of {TODAY}): " + ", ".join(f"{t} {len(r):,}" for t, r in ROWS.items()))
