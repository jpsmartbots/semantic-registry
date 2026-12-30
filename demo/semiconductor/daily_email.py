#!/usr/bin/env python3
"""Build the daily summary email from the governed definitions in the registry.

    python daily_email.py <registry-dir> <warehouse.duckdb> <recipient.yaml> <out-dir>

Every figure is computed by running the SQL bound to a governed metric (the same
objects the chat receives from the engine). Nothing about what a metric means is
written in this file: change a definition in the registry and the email changes.
Writes <out-dir>/daily-summary-<recipient>.html and .eml and prints the subject.
"""
from __future__ import annotations

import glob
import html
import os
import sys
from datetime import date, datetime, timedelta
from email.message import EmailMessage
from urllib.parse import quote

import duckdb
import yaml

REG, DB, CONFIG, OUT = sys.argv[1:5]
cfg = yaml.safe_load(open(CONFIG))
objects = {}
for path in glob.glob(f"{REG}/domains/*/*/*.yaml"):
    o = yaml.safe_load(open(path))
    objects[o["id"]] = o
con = duckdb.connect(":memory:")
con.execute(f"ATTACH '{DB}' AS workspace (READ_ONLY)")
TODAY = date.today()
used: list[str] = []


def governed_sql(metric_id: str) -> str:
    if metric_id not in used:
        used.append(metric_id)
    return next(m["ref"] for m in objects[metric_id]["source_mappings"] if m["platform"] == "warehouse")


def value(metric_id: str) -> float:
    return float(con.execute(governed_sql(metric_id)).fetchone()[0])


def breakdown(metric_id: str, final_select: str) -> list[tuple]:
    """Keep the governed statement and replace only its final SELECT."""
    sql = governed_sql(metric_id)
    return con.execute(sql[:sql.rindex("SELECT")] + final_select).fetchall()


def snapshot(metric_id: str, how: str) -> float | None:
    """What this email reported on an earlier morning."""
    monday = TODAY - timedelta(days=TODAY.weekday())
    cond = {"previous_day": f"snapshot_date = DATE '{TODAY - timedelta(days=1)}'",
            "week_start": f"snapshot_date < DATE '{monday}'",
            "seven_days_ago": f"snapshot_date = DATE '{TODAY - timedelta(days=7)}'"}[how]
    row = con.execute(f"SELECT metric_value FROM workspace.scm.kpi_daily_snapshot WHERE metric_id = ? AND {cond} "
                      "ORDER BY snapshot_date DESC LIMIT 1", [metric_id]).fetchone()
    return float(row[0]) if row else None


def money(v: float) -> str:
    m = v / 1e6
    return f"${m:,.0f}M" if abs(m - round(m)) < 0.05 else f"${m:,.1f}M"


def pct(v: float, digits: int = 0) -> str:
    return f"{v * 100:.{digits}f}%"


def points(delta: float) -> str:
    p = f"{abs(delta) * 100:.1f}".rstrip("0").rstrip(".")
    return f"{p} point" + ("" if p == "1" else "s")


# ---------------------------------------------------------------- tiles
tiles = []
for t in cfg["tiles"]:
    v = value(t["metric"])
    fmt = t.get("format", "percent")
    shown = money(v) if fmt == "money" else pct(v, 1 if fmt == "percent1" else 0)
    note, good = "", None
    prev = snapshot(t["metric"], t["compare"]) if t.get("compare") else None
    if prev is not None and abs(v - prev) > 1e-9:
        up = v > prev
        good = up == (t.get("better", "up") == "up")
        amount = money(abs(v - prev)) if fmt == "money" else points(v - prev)
        note = f"{'Up' if up else 'Down'} {amount}{' this week' if fmt == 'money' and t['compare'] == 'week_start' else ''}"
    elif t.get("better") == "down" and fmt == "money":
        note, good = ("Over budget" if v > 0 else "Within budget"), v <= 0
    tiles.append({"label": t["label"], "value": shown, "note": note, "good": good, "metric": t["metric"], "raw": v, "prev": prev})

# ---------------------------------------------------------------- coverage by end market and the gap
markets = breakdown("metric.quarter_coverage",
                    "SELECT end_market, SUM(amount) FILTER (WHERE bucket = 'PLAN') AS plan, "
                    "SUM(amount) FILTER (WHERE bucket IN ('BILLED', 'BACKLOG_DUE')) AS covered FROM position "
                    "GROUP BY end_market ORDER BY plan DESC")
markets = [{"name": n, "plan": float(p), "covered": float(c), "coverage": float(c) / float(p), "gap": float(p) - float(c)}
           for n, p, c in markets]
coverage = value("metric.quarter_coverage")
total_gap = sum(m["gap"] for m in markets)
worst = min(markets, key=lambda m: m["coverage"])
HIGH = cfg["attention"]["coverage_high_below"]

attention = []
for m in markets:
    if m["coverage"] < HIGH:
        attention.append(("High", f"{m['name']} coverage is below {pct(HIGH)}", f"{money(m['gap'])} gap"))

opex = value("metric.operating_expense_vs_budget")
if opex > cfg["attention"]["opex_over"]:
    top = con.execute("SELECT x.category FROM workspace.scm.opex_lines x JOIN workspace.scm.fiscal_quarters q "
                      "ON q.fiscal_quarter_id = x.fiscal_quarter_id AND CURRENT_DATE BETWEEN q.start_date AND q.end_date "
                      "ORDER BY x.actual_qtd - x.budget_qtd DESC LIMIT 1").fetchone()[0]
    attention.append(("Medium", f"Operating expense is over budget, mainly {top.lower()}", f"{money(opex)} over"))

fty = value("metric.final_test_yield")
fty_sql = governed_sql("metric.final_test_yield")
low_sites = [r[0] for r in con.execute("SELECT t.site_id, " + fty_sql[len("SELECT "):] + " GROUP BY t.site_id").fetchall()
             if r[1] < cfg["attention"]["site_yield_below"]]
fty_prev = snapshot("metric.final_test_yield", "seven_days_ago")
fty_fell = fty_prev is not None and fty_prev - fty >= cfg["attention"]["yield_drop_points"] / 100 - 1e-9
same_market = False
if low_sites:
    count = {1: "one", 2: "two", 3: "three"}.get(len(low_sites), str(len(low_sites)))
    attention.append(("Watch", f"Final test yield is down at {count} assembly and test site{'s' if len(low_sites) > 1 else ''}", pct(fty)))
    hit = con.execute("SELECT m.end_market_name FROM workspace.scm.test_lots t JOIN workspace.scm.parts p ON p.part_number = t.part_number "
                      "JOIN workspace.scm.product_families f ON f.family_id = p.family_id JOIN workspace.scm.end_markets m "
                      f"ON m.end_market_cd = f.end_market_cd WHERE t.site_id IN ({', '.join(repr(s) for s in low_sites)}) "
                      "AND t.test_date > CURRENT_DATE - INTERVAL 7 DAY GROUP BY 1 ORDER BY SUM(t.units_tested) DESC LIMIT 1").fetchone()
    same_market = bool(hit) and hit[0] == worst["name"]
elif fty_fell:
    attention.append(("Watch", "Final test yield fell this week", pct(fty)))

# ---------------------------------------------------------------- the words
billed = value("metric.billed_revenue")
plan = sum(m["plan"] for m in markets)
q_start, q_end = con.execute("SELECT start_date, end_date FROM workspace.scm.fiscal_quarters "
                             "WHERE CURRENT_DATE BETWEEN start_date AND end_date").fetchone()
elapsed = ((TODAY - q_start).days + 1) / ((q_end - q_start).days + 1)
sentences = ["Billing is on track" if billed / plan >= elapsed - 0.05 else "Billing is behind the pace of the quarter"]
if worst["coverage"] < HIGH:
    sentences[0] += f", but {worst['name']} is {pct(worst['coverage'])} covered and holds {money(worst['gap'])} of the {money(total_gap)} gap."
else:
    sentences[0] += f" and every end market is at least {pct(worst['coverage'])} covered."
if fty_fell or low_sites:
    sentences.append("Final test yield fell this week" + (" and affects the same end market." if same_market else "."))
summary = "Good morning. " + " ".join(sentences)
subject = f"Daily summary: {pct(coverage)} covered" + (f", {worst['name']} needs attention" if worst["coverage"] < HIGH else "")
drafts = [objects[i] for i in used if objects[i]["status"] != "approved"]
question = f"Are we covered for this quarter's revenue plan? Where is the gap?"

# ---------------------------------------------------------------- HTML
GREEN, RED, INK, MUTED, LINE = "#107c10", "#c50f1f", "#1f1f1f", "#616161", "#d6d6d6"
LEVEL = {"High": RED, "Medium": "#8a5a00", "Watch": "#424242"}
e = html.escape


def cell(inner: str, extra: str = "") -> str:
    return f'<td style="border:1px solid {LINE};padding:14px 16px;vertical-align:top;{extra}">{inner}</td>'


tile_html = "".join(cell(
    f'<div style="font-size:14px;color:{MUTED}">{e(t["label"])}</div>'
    f'<div style="font-size:30px;font-weight:700;color:{INK};margin:4px 0">{t["value"]}</div>'
    f'<div style="font-size:15px;font-weight:600;color:{GREEN if t["good"] else RED}">{e(t["note"]) or "&nbsp;"}</div>',
    f"width:{100 // len(tiles)}%") for t in tiles)
attention_html = "".join(
    f'<tr><td style="padding:12px 6px;border-bottom:1px solid {LINE};font-weight:700;color:{LEVEL[level]};width:90px">{level}</td>'
    f'<td style="padding:12px 6px;border-bottom:1px solid {LINE}">{e(text)}</td>'
    f'<td style="padding:12px 6px;border-bottom:1px solid {LINE};text-align:right;font-weight:700;white-space:nowrap">{e(amount)}</td></tr>'
    for level, text, amount in attention) or f'<tr><td style="padding:12px 6px;color:{MUTED}">Nothing needs attention today.</td></tr>'
market_html = "".join(cell(
    f'<div style="font-size:14px;color:{MUTED}">{e(m["name"])}</div>'
    f'<div style="font-size:26px;font-weight:700;color:{RED if m["coverage"] < HIGH else INK}">{pct(m["coverage"])}</div>',
    f"width:{100 // len(markets)}%;" + ("background:#fdf3f4;" if m["coverage"] < HIGH else "")) for m in markets)
draft_html = "".join(
    f'<div style="margin:0 0 16px;padding:10px 14px;background:#fff4ce;border-left:4px solid #8a5a00;font-size:14px">'
    f'<b>{e(o["label"])} is using a draft definition (v{e(str(o["version"]))})</b>, pending approval by {e(o["owner"])}.</div>'
    for o in drafts)
defs_html = " &nbsp;·&nbsp; ".join(
    f'{e(objects[i]["label"])} v{e(str(objects[i]["version"]))}, {e(objects[i]["status"])}, {e(objects[i]["owner"])}' for i in used)
now = datetime.now()
stamp = now.strftime("%a ") + now.strftime("%I:%M %p").lstrip("0")
body = f"""<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>{e(subject)}</title></head>
<body style="margin:0;background:#f3f2f1;font-family:'Segoe UI',Arial,Helvetica,sans-serif;color:{INK}">
<div style="max-width:880px;margin:24px auto;background:#ffffff;border:1px solid {LINE};border-radius:6px;padding:28px 32px">
  <div style="font-size:24px;font-weight:600;margin-bottom:18px">{e(subject)}</div>
  <table role="presentation" style="width:100%;border-collapse:collapse;margin-bottom:18px"><tr>
    <td style="width:52px"><div style="width:44px;height:44px;border-radius:22px;background:#0f6cbd;color:#fff;font-weight:600;text-align:center;line-height:44px">EM</div></td>
    <td><div style="font-size:17px;font-weight:600">{e(cfg["from"])}</div><div style="font-size:14px;color:{MUTED}">To: {e(cfg["to"])}</div></td>
    <td style="text-align:right;font-size:14px;color:{MUTED}">{stamp}</td></tr></table>
  {draft_html}
  <p style="font-size:17px;line-height:1.5;margin:0 0 18px">{e(summary)}</p>
  <table role="presentation" style="width:100%;border-collapse:collapse;margin-bottom:22px"><tr>{tile_html}</tr></table>
  <div style="font-size:18px;font-weight:700;margin-bottom:4px">Needs attention</div>
  <table role="presentation" style="width:100%;border-collapse:collapse;margin-bottom:22px;font-size:16px">{attention_html}</table>
  <div style="font-size:18px;font-weight:700;margin-bottom:8px">Coverage by end market</div>
  <table role="presentation" style="width:100%;border-collapse:collapse;margin-bottom:22px"><tr>{market_html}</tr></table>
  <p style="font-size:17px;margin:0 0 8px"><a href="https://claude.ai/new?q={quote(question)}" style="color:#0f6cbd">Ask a follow-up question in Claude</a></p>
  <p style="font-size:14px;color:{MUTED};margin:0 0 6px">Data as of {now.strftime("%I:%M %p").lstrip("0")}. Same metric definitions as the chat.</p>
  <p style="font-size:12px;color:{MUTED};margin:0">Definitions used: {defs_html}</p>
</div></body></html>
"""
text = "\n".join([summary, ""] + [f"{t['label']}: {t['value']}  {t['note']}" for t in tiles] + ["", "Needs attention"]
                 + [f"  {level}: {txt}  ({amount})" for level, txt, amount in attention] + ["", "Coverage by end market"]
                 + [f"  {m['name']}: {pct(m['coverage'])}" for m in markets])

os.makedirs(OUT, exist_ok=True)
stem = os.path.join(OUT, f"daily-summary-{cfg['id']}")
with open(stem + ".html", "w", encoding="utf-8") as fh:
    fh.write(body)
msg = EmailMessage()
msg["Subject"], msg["From"], msg["To"] = subject, f"{cfg['from']} <metrics@calderridge.example>", f"{cfg['to']} <{cfg['id']}@calderridge.example>"
msg.set_content(text)
msg.add_alternative(body, subtype="html")
with open(stem + ".eml", "wb") as fh:
    fh.write(bytes(msg))

print(f"Subject: {subject}\n")
print(text)
for o in drafts:
    print(f"\nNOTE: {o['label']} is a draft (v{o['version']}), pending approval by {o['owner']}.")
print(f"\nWritten: {stem}.html")
