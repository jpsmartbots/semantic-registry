#!/usr/bin/env python3
"""Author the governed registry content for the Calder Ridge Semiconductor demo.

Writes canonical YAML through the `Registry` authoring API, so every object passes
the same schema the engine serves. Two sets:

    python build_content.py base   <registry-dir>   # what the demo starts with (68 approved objects)
    python build_content.py change <registry-dir>   # what change request FIN-CR-031 alters (safety net for the live step)

setup.sh runs both, so the YAML in ~/calder-demo is always the output of this script.
"""
from __future__ import annotations

import sys

from smartbots_registry import Registry

SC, FIN, QA = "supply_chain", "finance", "quality"
EDO = "Enterprise data office"
FINOPS = "Finance operations"
FPA = "Financial planning and analysis"
PLAN = "Supply chain planning"
SALESOPS = "Sales operations"
QE = "Quality engineering"
EFFECTIVE = "2026-11-02"
T = "workspace.scm"

SRC = {
    "FIN-012": ("FIN-STD-012 Revenue Plan Coverage Standard (rev 1.2)", "sources/FIN-STD-012-revenue-plan-coverage.md"),
    "FIN-004": ("FIN-STD-004 Fiscal Calendar and Plan Versions (rev 3)", "sources/FIN-STD-004-fiscal-calendar-and-plan-versions.md"),
    "FIN-009": ("FIN-STD-009 Margin and Operating Expense Reporting (rev 2)", "sources/FIN-STD-009-margin-and-operating-expense.md"),
    "OPS-WS": ("Supply review workshop notes, 12 November", "sources/OPS-WS-supply-review-workshop.md"),
    "QA-005": ("QA-STD-005 Final Test Yield and Quality Holds (rev 4)", "sources/QA-STD-005-final-test-yield-and-quality-holds.md"),
    "FIN-CR-031": ("FIN-CR-031 Change request: backlog on quality hold (approved for drafting)", "sources/FIN-CR-031-backlog-on-quality-hold.md"),
}
PROFILE = {"source": "Warehouse profile of workspace.scm (tables, columns, observed values)", "ref": "profiles/workspace.scm.json"}

# ---- governed SQL, written once ------------------------------------------------------------------
THIS_Q = f"{T}.fiscal_quarters q WHERE CURRENT_DATE BETWEEN q.start_date AND q.end_date"
IN_Q = f"JOIN {T}.fiscal_quarters q ON CURRENT_DATE BETWEEN q.start_date AND q.end_date"
DIMS = (f"JOIN {T}.parts pt ON pt.part_number = {{a}}.part_number JOIN {T}.product_families f ON f.family_id = pt.family_id "
        f"JOIN {T}.end_markets m ON m.end_market_cd = f.end_market_cd JOIN {T}.customers c ON c.customer_id = {{a}}.customer_id")
QUALITY_HOLD_CASE = (f"WHEN o.committed_date <= q.end_date AND EXISTS (SELECT 1 FROM {T}.quality_holds h "
                     "WHERE h.part_number = o.part_number AND h.released_date IS NULL) THEN 'QUALITY_HOLD' ")


def coverage_sql(final: str, quality_hold: bool = False) -> str:
    """The one governed statement behind coverage, backlog due and the gap. Only the final SELECT differs."""
    return (
        f"WITH q AS (SELECT fiscal_quarter_id, start_date, end_date FROM {T}.fiscal_quarters "
        "WHERE CURRENT_DATE BETWEEN start_date AND end_date), "
        "position AS ("
        "SELECT m.end_market_name AS end_market, f.family_name AS product_family, CAST(NULL AS VARCHAR) AS part_number, "
        "CAST(NULL AS VARCHAR) AS customer_name, 'PLAN' AS bucket, p.plan_amount AS amount "
        f"FROM {T}.revenue_plan p JOIN q ON q.fiscal_quarter_id = p.fiscal_quarter_id "
        f"JOIN {T}.product_families f ON f.family_id = p.family_id JOIN {T}.end_markets m ON m.end_market_cd = f.end_market_cd "
        "WHERE p.plan_version_cd = 'AOP' "
        "UNION ALL SELECT m.end_market_name, f.family_name, i.part_number, c.customer_name, 'BILLED', i.amount "
        f"FROM {T}.invoices i JOIN q ON i.invoice_date BETWEEN q.start_date AND q.end_date {DIMS.format(a='i')} "
        "UNION ALL SELECT m.end_market_name, f.family_name, o.part_number, c.customer_name, "
        "CASE WHEN o.hold_cd = 'CRH' THEN 'CREDIT_HOLD' "
        + (QUALITY_HOLD_CASE if quality_hold else "") +
        "WHEN o.committed_date <= q.end_date THEN 'BACKLOG_DUE' "
        "WHEN o.delay_reason_cd = 'WAF' THEN 'WAITING_ON_WAFERS' WHEN o.delay_reason_cd = 'YLD' THEN 'TEST_YIELD_LOSS' "
        "ELSE 'RESCHEDULED' END, o.amount "
        f"FROM {T}.order_lines o JOIN q ON LEAST(o.requested_date, o.committed_date) <= q.end_date {DIMS.format(a='o')} "
        "WHERE o.line_status_cd = 'OPN'), "
        "gap AS ("
        "SELECT end_market, product_family, part_number, customer_name, bucket AS reason, amount FROM position "
        "WHERE bucket NOT IN ('PLAN', 'BILLED', 'BACKLOG_DUE') "
        "UNION ALL SELECT end_market, product_family, NULL, NULL, 'NOT_YET_BOOKED', "
        "SUM(CASE WHEN bucket = 'PLAN' THEN amount ELSE -amount END) FROM position GROUP BY end_market, product_family) "
        + final
    )


COVERAGE_FINAL = ("SELECT SUM(amount) FILTER (WHERE bucket IN ('BILLED', 'BACKLOG_DUE')) / "
                  "SUM(amount) FILTER (WHERE bucket = 'PLAN') FROM position")
REUSE = "Reuse the WITH clause of metric.quarter_coverage unchanged and replace only its final SELECT: "

OBJECTS: list[dict] = []


def wh(ref: str) -> list[dict]:
    return [{"platform": "warehouse", "ref": ref}]


def src(code: str, quote: str | None = None) -> dict:
    source, ref = SRC[code]
    return {"source": source, "ref": ref, **({"quote": quote} if quote else {})}


def obj(set_: str, type_: str, domain: str, name: str, definition: str, *, owner: str, prov: list[dict],
        status: str = "approved", version: str = "1.0.0", **kw) -> None:
    OBJECTS.append({"_set": set_, "type": type_, "name": name, "definition": definition, "domain": domain, "owner": owner,
                    "status": status, "version": version, "effective_date": EFFECTIVE, "target_platforms": ["claude"],
                    "provenance": prov, **kw})


def entity(domain, name, definition, table, key, *, kind="factual", prov=None, **kw):
    obj("base", "entity", domain, name, definition, kind=kind, owner=EDO, prov=prov or [PROFILE],
        source_mappings=wh(f"{T}.{table} (one row per {kw.pop('grain', name.replace('_', ' '))}; key {key})"), **kw)


def rel(domain, name, label, definition, subject, object_, join, *, cardinality="many_to_one", inverse=None, prov=None):
    relation = {"subject": f"entity.{subject}", "object": f"entity.{object_}", "cardinality": cardinality,
                **({"inverse_label": inverse} if inverse else {})}
    obj("base", "relationship", domain, name, definition, label=label, kind="factual", owner=EDO, prov=prov or [PROFILE],
        relation=relation, references=[f"entity.{subject}", f"entity.{object_}"], source_mappings=wh(f"join: {join}"))


def term(set_, domain, name, definition, owner, code, *, ref=None, quote=None, profile=False, **kw):
    obj(set_, "business_term", domain, name, definition, owner=owner,
        prov=[src(code, quote)] + ([PROFILE] if profile else []), source_mappings=wh(ref) if ref else [], **kw)


def rule(set_, domain, name, definition, owner, code, refs, counter=None, quote=None, **kw):
    obj(set_, "business_rule", domain, name, definition, kind="decision", owner=owner, prov=[src(code, quote)],
        references=refs, counter_examples=counter or [], **kw)


def metric(set_, domain, name, label, definition, owner, code, sql, refs, synonyms, counter=None, extra_prov=None, **kw):
    obj(set_, "metric", domain, name, definition, label=label, kind="factual", owner=owner,
        prov=[src(code)] + (extra_prov or []), references=refs, synonyms=synonyms, counter_examples=counter or [],
        source_mappings=wh(sql), **kw)


# =============================================================== entities (from the warehouse scan)
entity(SC, "part_number", "A sellable device, identified by its part number. Each part belongs to one product family and "
       "has one foundry and one assembly and test site.", "parts", "part_number", grain="part",
       synonyms=["part", "parts", "device", "SKU", "product"],
       counter_examples=["A part is not a product family: plans are set by family, orders are placed by part."])
entity(SC, "product_family", "A group of parts planned and reported together. The revenue plan is set at this level.",
       "product_families", "family_id", synonyms=["family", "product line", "product group"])
entity(SC, "end_market", "The market a product family is sold into: Automotive, Industrial, Mobile or IoT.", "end_markets",
       "end_market_cd", synonyms=["market", "segment", "business segment", "vertical"],
       counter_examples=["An end market is a property of the product family, not of the customer: a distributor buys parts from several end markets."],
       prov=[PROFILE, src("FIN-012")])
entity(SC, "customer", "A company that buys parts: a device maker, a distributor or a contract manufacturer.", "customers",
       "customer_id", synonyms=["customers", "account", "buyer"])
entity(SC, "customer_order", "One line of a customer sales order: one part, one quantity, one requested date and one "
       "committed ship date.", "order_lines", "order_line_id", kind="temporal", grain="order line",
       synonyms=["order", "orders", "order line", "sales order", "booking"],
       counter_examples=["An order line is not revenue: it becomes billed revenue only when it ships and is invoiced.",
                         "Cancelled lines stay in the table with status CXL."],
       prov=[PROFILE, src("OPS-WS")])
entity(SC, "manufacturing_site", "A partner site that makes our parts: a foundry that fabricates wafers, or an assembly "
       "and test site. Calder Ridge owns no factories.", "sites", "site_id",
       synonyms=["site", "factory", "foundry", "assembly and test site", "OSAT", "supplier site"])
entity(SC, "wafer_start", "A batch of wafers released into fabrication at a foundry for one part.", "wafer_starts",
       "wafer_start_id", kind="temporal", synonyms=["wafer starts", "starts", "wafer release"],
       prov=[PROFILE, src("OPS-WS")])
entity(FIN, "invoice", "A billing document raised when an order line ships. Invoiced amounts are billed revenue.", "invoices",
       "invoice_id", kind="temporal", synonyms=["invoices", "billing", "shipment invoice"], prov=[PROFILE, src("FIN-012")])
entity(FIN, "revenue_plan", "Planned revenue for a fiscal quarter and product family, held in several plan versions.",
       "revenue_plan", "fiscal_quarter_id + family_id + plan_version_cd", grain="quarter, family and plan version",
       synonyms=["plan table", "plan line"],
       counter_examples=["The table holds three versions of every plan. Summing it without a version triples the number."],
       prov=[PROFILE, src("FIN-004")])
entity(FIN, "fiscal_quarter", "A quarter of the fiscal year. The fiscal year ends on 31 January.", "fiscal_quarters",
       "fiscal_quarter_id", kind="temporal", synonyms=["quarter", "fiscal period"], prov=[PROFILE, src("FIN-004")])
entity(FIN, "operating_expense_line", "Quarter-to-date budget and actual operating expense for one cost centre and "
       "category.", "opex_lines", "fiscal_quarter_id + cost_centre + category", grain="quarter, cost centre and category",
       synonyms=["opex line", "expense line", "cost centre spend"], prov=[PROFILE, src("FIN-009")])
entity(QA, "test_lot", "A lot of finished units put through final test at an assembly and test site.", "test_lots",
       "test_lot_id", kind="temporal", synonyms=["test lots", "final test lot", "lot"], prov=[PROFILE, src("QA-005")])
entity(QA, "quality_hold", "A hold that stops a part from shipping until quality engineering releases it.", "quality_holds",
       "hold_id", kind="temporal", synonyms=["quality holds", "hold", "ship hold"], prov=[PROFILE, src("QA-005")])

# =============================================================== relationships (the join paths)
rel(SC, "part_in_family", "belongs to", "Each part belongs to one product family.", "part_number", "product_family",
    "parts.family_id = product_families.family_id", inverse="contains")
rel(SC, "family_sold_into_end_market", "sold into", "Each product family is sold into one end market.", "product_family",
    "end_market", "product_families.end_market_cd = end_markets.end_market_cd", inverse="is served by")
rel(SC, "order_for_part", "orders", "Each order line is for one part.", "customer_order", "part_number",
    "order_lines.part_number = parts.part_number", inverse="is ordered on")
rel(SC, "order_placed_by_customer", "placed by", "Each order line is placed by one customer.", "customer_order", "customer",
    "order_lines.customer_id = customers.customer_id", inverse="places")
rel(SC, "part_fabricated_at", "fabricated at", "The foundry that fabricates the wafers for a part.", "part_number",
    "manufacturing_site", "parts.foundry_site_id = sites.site_id", inverse="fabricates")
rel(SC, "part_tested_at", "assembled and tested at", "The site that assembles and tests a part.", "part_number",
    "manufacturing_site", "parts.test_site_id = sites.site_id", inverse="assembles and tests")
rel(SC, "wafer_start_for_part", "starts wafers for", "Each wafer start is for one part.", "wafer_start", "part_number",
    "wafer_starts.part_number = parts.part_number", inverse="has wafer starts")
rel(SC, "wafer_start_at_site", "started at", "The foundry where the wafers were started.", "wafer_start", "manufacturing_site",
    "wafer_starts.site_id = sites.site_id", inverse="runs")
rel(FIN, "invoice_bills_order", "bills", "Each invoice bills one order line.", "invoice", "customer_order",
    "invoices.order_line_id = order_lines.order_line_id", inverse="is billed by")
rel(FIN, "invoice_for_part", "invoices", "The part that was shipped and invoiced.", "invoice", "part_number",
    "invoices.part_number = parts.part_number", inverse="is invoiced on")
rel(FIN, "invoice_to_customer", "billed to", "The customer the invoice was raised to.", "invoice", "customer",
    "invoices.customer_id = customers.customer_id", inverse="is billed on")
rel(FIN, "plan_for_family", "plans revenue for", "Each plan line is for one product family.", "revenue_plan", "product_family",
    "revenue_plan.family_id = product_families.family_id", inverse="is planned in", prov=[PROFILE, src("FIN-004")])
rel(FIN, "plan_for_quarter", "is planned for", "Each plan line is for one fiscal quarter.", "revenue_plan", "fiscal_quarter",
    "revenue_plan.fiscal_quarter_id = fiscal_quarters.fiscal_quarter_id", inverse="has plan")
rel(FIN, "expense_in_quarter", "is reported in", "Each operating expense line is for one fiscal quarter.",
    "operating_expense_line", "fiscal_quarter", "opex_lines.fiscal_quarter_id = fiscal_quarters.fiscal_quarter_id", inverse="has expense")
rel(QA, "test_lot_of_part", "tests", "Each test lot is of one part.", "test_lot", "part_number",
    "test_lots.part_number = parts.part_number", inverse="is tested in")
rel(QA, "test_lot_at_site", "tested at", "The assembly and test site that ran the lot.", "test_lot", "manufacturing_site",
    "test_lots.site_id = sites.site_id", inverse="runs test for")
rel(QA, "quality_hold_on_part", "holds", "Each quality hold is on one part.", "quality_hold", "part_number",
    "quality_holds.part_number = parts.part_number", inverse="is held by")
rel(QA, "quality_hold_at_site", "raised at", "The site where the hold was raised.", "quality_hold", "manufacturing_site",
    "quality_holds.site_id = sites.site_id", inverse="raised")

# =============================================================== terms: finance
term("base", FIN, "current_fiscal_quarter", "The fiscal quarter that contains today. The fiscal year ends on 31 January, so "
     "the quarters are February to April, May to July, August to October and November to January.", FINOPS, "FIN-004",
     synonyms=["this quarter", "the quarter", "current quarter", "quarter to date", "QTD", "this fiscal quarter"],
     counter_examples=["Not the calendar quarter: October belongs to fiscal Q3 and January to fiscal Q4.",
                       "Never use a date function that returns the calendar quarter."],
     references=["entity.fiscal_quarter"], ref=THIS_Q, profile=True,
     quote="Every report that says 'the quarter' means the fiscal quarter.")
term("base", FIN, "approved_revenue_plan", "The revenue plan approved by the board for a fiscal quarter, held by product "
     "family as plan version AOP.", FINOPS, "FIN-004",
     synonyms=["plan", "the plan", "revenue plan", "approved plan", "operating plan", "AOP", "plan of record"],
     counter_examples=["Not the stretch target (STR), which is about 6% higher.", "Not the latest forecast (FCS), which sales updates each month."],
     references=["entity.revenue_plan", "term.plan_version", "rule.plan_means_approved_plan"],
     ref=f"{T}.revenue_plan p WHERE p.plan_version_cd = 'AOP'", quote="When a report says 'plan' without a qualifier, it means AOP.")
term("base", FIN, "plan_version", "Which version of the revenue plan a plan line belongs to.", FINOPS, "FIN-004", profile=True,
     synonyms=["plan type", "plan scenario", "version of the plan"], references=["entity.revenue_plan"],
     values=[{"value": "AOP", "label": "Approved operating plan", "aliases": ["approved plan", "operating plan", "plan of record", "board plan"]},
             {"value": "STR", "label": "Stretch target", "aliases": ["stretch", "stretch goal", "stretch plan"]},
             {"value": "FCS", "label": "Latest forecast", "aliases": ["forecast", "outlook", "latest view", "sales forecast"]}],
     ref=f"{T}.revenue_plan.plan_version_cd")

# =============================================================== terms: supply chain
term("base", SC, "backlog", "Open order lines that have not shipped, whatever their date and whether or not they are on hold.",
     SALESOPS, "OPS-WS", synonyms=["open orders", "order backlog", "open order book", "unshipped orders"],
     counter_examples=["Backlog is not coverage: only backlog due this quarter counts toward quarter coverage.",
                       "Includes lines on credit hold and lines committed for later quarters."],
     references=["entity.customer_order", "term.order_line_status"], ref=f"{T}.order_lines o WHERE o.line_status_cd = 'OPN'")
term("base", SC, "backlog_due_this_quarter", "Open order lines whose committed ship date is on or before the last day of "
     "the current fiscal quarter, excluding lines on credit hold.", FINOPS, "FIN-012",
     synonyms=["backlog due", "backlog due in the quarter", "shippable backlog", "backlog in the quarter"],
     counter_examples=["Uses the committed ship date, not the date the customer requested.",
                       "Excludes lines on credit hold and cancelled lines.",
                       "A line committed earlier in the quarter that has not shipped yet still counts: it is late, not lost."],
     references=["metric.quarter_coverage", "term.backlog", "term.current_fiscal_quarter", "term.order_hold",
                 "rule.coverage_counts_backlog_due_only"],
     ref=REUSE + "SELECT SUM(amount) FROM position WHERE bucket = 'BACKLOG_DUE'",
     quote="Backlog counts only when the committed ship date falls inside the quarter.")
term("base", SC, "plan_gap", "The part of the approved revenue plan that is neither billed nor in backlog due this quarter.",
     FINOPS, "FIN-012", synonyms=["gap", "the gap", "gap to plan", "shortfall", "coverage gap", "uncovered plan"],
     counter_examples=["The gap is not lost revenue: orders can still be booked or pulled in before the quarter ends.",
                       "Not the difference between plan and forecast."],
     references=["metric.quarter_coverage", "term.gap_reason", "term.approved_revenue_plan", "rule.gap_has_one_reason"],
     ref=REUSE + "SELECT SUM(amount) FROM gap. To locate the gap, group the gap rows by end_market, product_family or reason.")
term("base", SC, "gap_reason", "Why a dollar of the approved plan is not covered. Each dollar of the gap has exactly one reason.",
     FINOPS, "FIN-012", synonyms=["reason for the gap", "gap driver", "gap category", "why we are short"],
     references=["term.plan_gap", "term.delay_reason", "term.order_hold", "rule.gap_has_one_reason"],
     values=[{"value": "WAITING_ON_WAFERS", "label": "Waiting on wafers", "aliases": ["wafers", "wafer supply", "foundry allocation", "supply constrained"]},
             {"value": "TEST_YIELD_LOSS", "label": "Lost to test yield", "aliases": ["yield", "test yield", "yield loss", "low yield"]},
             {"value": "CREDIT_HOLD", "label": "On credit hold", "aliases": ["credit hold", "credit block", "credit"]},
             {"value": "NOT_YET_BOOKED", "label": "Not yet booked", "aliases": ["unbooked", "no order yet", "not booked", "turns business"]},
             {"value": "RESCHEDULED", "label": "Rescheduled for another reason", "aliases": ["rescheduled", "pushed out, no reason"]}],
     ref="gap.reason, in the gap rows of metric.quarter_coverage")
term("base", SC, "pushed_out_order", "An open order line the customer asked for in the current fiscal quarter whose "
     "committed ship date is now after the quarter ends.", PLAN, "OPS-WS",
     synonyms=["pushed out", "slipped order", "push-out", "moved out of the quarter", "slipped"],
     counter_examples=["Not a cancelled order: the customer still wants it.", "Not a late order: a late order's committed date has already passed."],
     references=["entity.customer_order", "term.delay_reason", "term.current_fiscal_quarter"],
     ref=f"{T}.order_lines o {IN_Q} WHERE o.line_status_cd = 'OPN' AND o.requested_date <= q.end_date AND o.committed_date > q.end_date")
term("base", SC, "late_order", "An open order line whose committed ship date has passed.", PLAN, "OPS-WS",
     synonyms=["late customer orders", "late orders", "past due", "delinquent orders", "overdue orders"],
     counter_examples=["Measured against the committed date, not the customer's requested date."],
     references=["entity.customer_order", "term.backlog"],
     ref=f"{T}.order_lines o WHERE o.line_status_cd = 'OPN' AND o.committed_date < CURRENT_DATE")
term("base", SC, "order_line_status", "Where an order line is in its life.", SALESOPS, "OPS-WS", profile=True,
     synonyms=["order status", "line status"], references=["entity.customer_order"],
     values=[{"value": "OPN", "label": "Open", "aliases": ["open", "unshipped", "in backlog"]},
             {"value": "SHP", "label": "Shipped", "aliases": ["shipped", "billed", "invoiced", "closed"]},
             {"value": "CXL", "label": "Cancelled", "aliases": ["cancelled", "canceled", "cancellation"]}],
     ref=f"{T}.order_lines.line_status_cd")
term("base", SC, "order_hold", "A commercial hold that stops an order line from shipping.", FINOPS, "FIN-012", profile=True,
     synonyms=["hold code", "commercial hold", "order block"], references=["entity.customer_order"],
     counter_examples=["A commercial hold is not a quality hold: quality holds are placed on parts, not on orders."],
     values=[{"value": "NONE", "label": "No hold", "aliases": ["no hold", "released", "clear"]},
             {"value": "CRH", "label": "Credit hold", "aliases": ["credit hold", "on credit hold", "credit block", "credit review"]}],
     ref=f"{T}.order_lines.hold_cd")
term("base", SC, "delay_reason", "Why supply moved an order line's committed ship date later than the customer asked for. "
     "Empty when the line is on schedule.", PLAN, "OPS-WS", profile=True,
     synonyms=["push-out reason", "reason for delay", "supply reason"], references=["entity.customer_order", "term.pushed_out_order"],
     values=[{"value": "WAF", "label": "Waiting on wafers", "aliases": ["wafers", "wafer supply", "foundry allocation", "wafer shortage"]},
             {"value": "YLD", "label": "Test yield loss", "aliases": ["yield", "test yield", "low yield", "yield loss"]}],
     ref=f"{T}.order_lines.delay_reason_cd")
term("base", SC, "end_market_segment", "The code for the end market a product family is sold into.", FINOPS, "FIN-012",
     profile=True, synonyms=["end market code", "market code", "segment code"], references=["entity.end_market"],
     values=[{"value": "AUT", "label": "Automotive", "aliases": ["automotive", "auto", "cars", "vehicles"]},
             {"value": "IND", "label": "Industrial", "aliases": ["industrial", "factory automation", "industry"]},
             {"value": "MOB", "label": "Mobile", "aliases": ["mobile", "handset", "handsets", "smartphone", "phones"]},
             {"value": "IOT", "label": "IoT", "aliases": ["iot", "internet of things", "connected devices", "smart home"]}],
     ref=f"{T}.end_markets.end_market_cd")
term("base", SC, "site_type", "Whether a partner site is a foundry or an assembly and test site.", PLAN, "OPS-WS", profile=True,
     synonyms=["type of site", "site role"], references=["entity.manufacturing_site"],
     values=[{"value": "FAB", "label": "Foundry", "aliases": ["foundry", "fab", "wafer fab", "front end"]},
             {"value": "OSAT", "label": "Assembly and test site", "aliases": ["osat", "assembly", "test site", "assembly and test", "back end"]}],
     ref=f"{T}.sites.site_type_cd")
term("base", SC, "lead_time", "The standard number of weeks from wafer start to finished goods for a part.", PLAN, "OPS-WS",
     synonyms=["lead times", "manufacturing lead time", "cycle time"], references=["entity.part_number"],
     counter_examples=["Not the delivery time quoted to a customer, which adds order processing and transit."],
     ref=f"{T}.parts.lead_time_weeks", profile=True)

# =============================================================== terms: quality
term("base", QA, "open_quality_hold", "A quality hold that has not been released: the part cannot ship.", QE, "QA-005",
     synonyms=["quality holds", "open holds", "parts on hold", "on quality hold", "held parts"],
     counter_examples=["Not a credit hold, which is commercial and sits on the order.", "A released hold keeps its record but no longer stops shipment."],
     references=["entity.quality_hold", "term.hold_reason"], ref=f"{T}.quality_holds h WHERE h.released_date IS NULL")
term("base", QA, "hold_reason", "Why quality engineering placed a hold.", QE, "QA-005", profile=True,
     synonyms=["quality hold reason", "reason for hold"], references=["entity.quality_hold"],
     values=[{"value": "YLD", "label": "Low final test yield", "aliases": ["yield", "low yield", "test yield"]},
             {"value": "REL", "label": "Reliability monitor", "aliases": ["reliability", "reliability failure"]},
             {"value": "VIS", "label": "Visual or mechanical", "aliases": ["visual", "mechanical", "coplanarity"]},
             {"value": "DOC", "label": "Documentation", "aliases": ["paperwork", "certificate", "documentation"]}],
     ref=f"{T}.quality_holds.reason_cd")

# =============================================================== rules
rule("base", FIN, "quarter_means_fiscal_quarter", "'This quarter', 'the quarter' and 'quarter to date' always mean the "
     "current fiscal quarter. Never use the calendar quarter.", FINOPS, "FIN-004",
     ["term.current_fiscal_quarter", "entity.fiscal_quarter"],
     ["On 15 December the quarter started on 1 November, not on 1 October."])
rule("base", FIN, "plan_means_approved_plan", "'Plan' without a qualifier always means the approved operating plan (AOP). "
     "Report the stretch target or the forecast only when asked for by name.", FINOPS, "FIN-004",
     ["term.approved_revenue_plan", "term.plan_version"], ["Never add plan versions together."])
rule("base", SC, "coverage_counts_backlog_due_only", "Backlog counts toward quarter coverage only when its committed ship "
     "date is on or before the last day of the current fiscal quarter.", FINOPS, "FIN-012",
     ["metric.quarter_coverage", "term.backlog_due_this_quarter", "term.pushed_out_order"],
     ["An order the customer wants this quarter but supply has committed for next quarter is not covered.",
      "Counting every open order overstates coverage."])
rule("base", SC, "coverage_excludes_cancelled_and_credit_hold", "Cancelled order lines and order lines on credit hold never "
     "count toward quarter coverage, whatever their dates.", FINOPS, "FIN-012",
     ["metric.quarter_coverage", "term.order_hold", "term.order_line_status"],
     ["A credit hold released before quarter end counts again from the day it is released."])
rule("base", SC, "gap_has_one_reason", "Each dollar of the plan gap is given exactly one reason. Credit hold takes "
     "precedence over a supply reason. Whatever is left after all open order lines is 'not yet booked'.", FINOPS, "FIN-012",
     ["term.plan_gap", "term.gap_reason"], ["Reasons are never double counted, so they always add up to the gap."])
rule("base", SC, "coverage_attention_threshold", "In the daily summary an end market below 80% coverage is flagged High. "
     "Between 80% and 90% it is flagged Watch from the eighth week of the quarter.", FINOPS, "FIN-012",
     ["metric.quarter_coverage", "entity.end_market"])
rule("base", SC, "on_time_measured_against_committed_date", "On-time delivery is measured by order line against the "
     "committed ship date, never against the customer's requested date.", PLAN, "OPS-WS",
     ["metric.on_time_delivery", "entity.customer_order"], ["A line shipped on its committed date is on time even if the customer asked for it earlier."])
rule("base", FIN, "gross_margin_at_standard_cost", "Within the quarter, gross margin is reported at standard cost of the "
     "units billed. Manufacturing variances and inventory reserves are added only at quarter close.", FPA, "FIN-009",
     ["metric.gross_margin", "entity.invoice"], ["A daily margin figure is not the reported margin for the quarter."])
rule("base", FIN, "opex_against_phased_budget", "Operating expense is compared with the quarter-to-date phased budget, not "
     "the full-quarter budget. A total more than $1M over is flagged Medium in the daily summary.", FPA, "FIN-009",
     ["metric.operating_expense_vs_budget", "entity.operating_expense_line"])
rule("base", QA, "yield_reported_on_trailing_seven_days", "Final test yield is reported on the trailing seven days. A fall "
     "of two points or more week over week, or any site below 90%, is flagged Watch in the daily summary.", QE, "QA-005",
     ["metric.final_test_yield", "entity.test_lot"], ["Quarter-to-date yield hides a problem that started this week."])
rule("base", QA, "low_yield_triggers_quality_hold", "Three consecutive lots below 90% final test yield at one site put the "
     "part on quality hold until quality engineering releases it.", QE, "QA-005",
     ["term.open_quality_hold", "metric.final_test_yield", "entity.quality_hold"])

# =============================================================== metrics
COVERAGE_DEF = ("The share of the approved revenue plan that is already billed or in backlog due this quarter. Billed revenue "
                "plus backlog due in the quarter, divided by the approved plan.")
COVERAGE_SYN = ["covered", "plan coverage", "on track for the quarter", "coverage", "revenue plan coverage", "coverage of plan"]
COVERAGE_REFS = ["term.approved_revenue_plan", "term.backlog_due_this_quarter", "term.current_fiscal_quarter", "term.plan_gap",
                 "metric.billed_revenue", "rule.coverage_counts_backlog_due_only", "rule.coverage_excludes_cancelled_and_credit_hold"]
metric("base", SC, "quarter_coverage", "Quarter Coverage", COVERAGE_DEF, FINOPS, "FIN-012", coverage_sql(COVERAGE_FINAL),
       COVERAGE_REFS, COVERAGE_SYN,
       ["Excludes orders due in a later quarter.", "Excludes cancelled orders and orders on credit hold.",
        "Not the same as on-time delivery, which is measured in order lines shipped."], version="1.2.0")
metric("base", FIN, "billed_revenue", "Billed Revenue", "Invoiced amounts in the current fiscal quarter to date.", FINOPS,
       "FIN-012", f"SELECT SUM(i.amount) FROM {T}.invoices i {IN_Q} AND i.invoice_date BETWEEN q.start_date AND q.end_date",
       ["entity.invoice", "term.current_fiscal_quarter"],
       ["billed", "billings", "revenue to date", "invoiced revenue", "shipped revenue", "revenue quarter to date"],
       ["Not bookings: an order is billed only when it ships.", "Billed revenue alone understates coverage, because it ignores backlog due."])
metric("base", FIN, "gross_margin", "Gross Margin", "Billed revenue minus the standard cost of the units billed, divided by "
       "billed revenue, for the current fiscal quarter to date.", FPA, "FIN-009",
       f"SELECT 1 - SUM(i.standard_cost_amount) / SUM(i.amount) FROM {T}.invoices i {IN_Q} AND i.invoice_date BETWEEN q.start_date AND q.end_date",
       ["entity.invoice", "term.current_fiscal_quarter", "rule.gross_margin_at_standard_cost"],
       ["margin", "GM", "gross margin percent", "product margin"],
       ["At standard cost: excludes manufacturing variances and reserves until quarter close.", "Not operating margin."])
metric("base", FIN, "operating_expense_vs_budget", "Operating Expense vs Budget", "Quarter-to-date actual operating expense "
       "minus the quarter-to-date phased budget. Positive means over budget.", FPA, "FIN-009",
       f"SELECT SUM(x.actual_qtd - x.budget_qtd) FROM {T}.opex_lines x JOIN {T}.fiscal_quarters q ON q.fiscal_quarter_id = x.fiscal_quarter_id "
       "AND CURRENT_DATE BETWEEN q.start_date AND q.end_date",
       ["entity.operating_expense_line", "term.current_fiscal_quarter", "rule.opex_against_phased_budget"],
       ["opex vs budget", "expense vs budget", "opex variance", "spend against budget", "over budget"],
       ["Compared with the phased budget to date, not the full-quarter budget."])
metric("base", SC, "on_time_delivery", "On-Time Delivery", "The share of order lines shipped in the current fiscal quarter "
       "that shipped on or before their committed ship date.", PLAN, "OPS-WS",
       f"SELECT AVG(CASE WHEN i.invoice_date <= o.committed_date THEN 1.0 ELSE 0.0 END) FROM {T}.invoices i "
       f"JOIN {T}.order_lines o ON o.order_line_id = i.order_line_id {IN_Q} AND i.invoice_date BETWEEN q.start_date AND q.end_date",
       ["entity.customer_order", "entity.invoice", "rule.on_time_measured_against_committed_date"],
       ["OTD", "on time delivery", "delivery performance", "on-time shipment"],
       ["Counted by order line, not by revenue.", "Measured against the committed date, not the requested date."])
metric("base", SC, "late_backlog", "Late Backlog", "The value of open order lines whose committed ship date has passed.", PLAN,
       "OPS-WS", f"SELECT SUM(o.amount) FROM {T}.order_lines o WHERE o.line_status_cd = 'OPN' AND o.committed_date < CURRENT_DATE",
       ["term.late_order", "term.backlog"], ["value of late orders", "past due backlog", "delinquent backlog"],
       ["Still counts toward quarter coverage while the committed date is inside the quarter."])
metric("base", SC, "wafer_starts", "Wafer Starts", "Wafers released into fabrication in the last four weeks.", PLAN, "OPS-WS",
       f"SELECT SUM(w.wafers) FROM {T}.wafer_starts w WHERE w.start_date > CURRENT_DATE - INTERVAL 28 DAY",
       ["entity.wafer_start", "entity.manufacturing_site"], ["starts", "wafer starts by foundry", "wafers started", "foundry starts"],
       ["Wafers started are not wafers out: output follows by the part's lead time."])
metric("base", QA, "final_test_yield", "Final Test Yield", "Units that passed final test divided by units tested, over the "
       "trailing seven days.", QE, "QA-005",
       f"SELECT SUM(t.units_passed) * 1.0 / SUM(t.units_tested) FROM {T}.test_lots t WHERE t.test_date > CURRENT_DATE - INTERVAL 7 DAY",
       ["entity.test_lot", "rule.yield_reported_on_trailing_seven_days"],
       ["test yield", "yield", "final yield", "FT yield", "yield by test site"],
       ["Not wafer sort yield, which is measured at the foundry.", "Weighted by units, not an average of lot yields."])
metric("base", QA, "open_quality_holds", "Open Quality Hold Count", "The number of quality holds that have not been released.",
       QE, "QA-005", f"SELECT COUNT(*) FROM {T}.quality_holds h WHERE h.released_date IS NULL",
       ["term.open_quality_hold", "entity.quality_hold"], ["number of quality holds", "how many holds", "holds open"])

# =============================================================== CHANGE: FIN-CR-031 (backlog on quality hold)
D = dict(status="draft")
CR = [src("FIN-012"), src("FIN-CR-031", "Backlog for a part under an open quality hold is not covered until the hold is released.")]
obj("change", "metric", SC, "quarter_coverage", "The share of the approved revenue plan that is already billed or in "
    "backlog due this quarter. Billed revenue plus backlog due in the quarter, divided by the approved plan. Backlog for a "
    "part under an open quality hold is not counted.", label="Quarter Coverage", kind="factual", owner=FINOPS, prov=CR,
    references=COVERAGE_REFS + ["term.open_quality_hold", "rule.coverage_excludes_quality_hold_backlog"], synonyms=COVERAGE_SYN,
    counter_examples=["Excludes orders due in a later quarter.", "Excludes cancelled orders and orders on credit hold.",
                      "Excludes backlog for a part under an open quality hold.",
                      "Not the same as on-time delivery, which is measured in order lines shipped."],
    source_mappings=wh(coverage_sql(COVERAGE_FINAL, quality_hold=True)), version="1.3.0", **D)
obj("change", "business_term", SC, "backlog_due_this_quarter", "Open order lines whose committed ship date is on or before "
    "the last day of the current fiscal quarter, excluding lines on credit hold and lines for a part under an open quality hold.",
    owner=FINOPS, prov=CR, synonyms=["backlog due", "backlog due in the quarter", "shippable backlog", "backlog in the quarter"],
    counter_examples=["Uses the committed ship date, not the date the customer requested.",
                      "Excludes lines on credit hold, cancelled lines and lines for a part under an open quality hold.",
                      "A line committed earlier in the quarter that has not shipped yet still counts: it is late, not lost."],
    references=["metric.quarter_coverage", "term.backlog", "term.current_fiscal_quarter", "term.order_hold",
                "term.open_quality_hold", "rule.coverage_counts_backlog_due_only"],
    source_mappings=wh(REUSE + "SELECT SUM(amount) FROM position WHERE bucket = 'BACKLOG_DUE'"), version="1.1.0", **D)
obj("change", "business_term", SC, "gap_reason", "Why a dollar of the approved plan is not covered. Each dollar of the gap "
    "has exactly one reason.", owner=FINOPS, prov=CR,
    synonyms=["reason for the gap", "gap driver", "gap category", "why we are short"],
    references=["term.plan_gap", "term.delay_reason", "term.order_hold", "term.open_quality_hold", "rule.gap_has_one_reason"],
    values=[{"value": "WAITING_ON_WAFERS", "label": "Waiting on wafers", "aliases": ["wafers", "wafer supply", "foundry allocation", "supply constrained"]},
            {"value": "TEST_YIELD_LOSS", "label": "Lost to test yield", "aliases": ["yield", "test yield", "yield loss", "low yield"]},
            {"value": "QUALITY_HOLD", "label": "On quality hold", "aliases": ["quality hold", "held by quality", "part on hold"]},
            {"value": "CREDIT_HOLD", "label": "On credit hold", "aliases": ["credit hold", "credit block", "credit"]},
            {"value": "NOT_YET_BOOKED", "label": "Not yet booked", "aliases": ["unbooked", "no order yet", "not booked", "turns business"]},
            {"value": "RESCHEDULED", "label": "Rescheduled for another reason", "aliases": ["rescheduled", "pushed out, no reason"]}],
    source_mappings=wh("gap.reason, in the gap rows of metric.quarter_coverage"), version="1.1.0", **D)
rule("change", SC, "coverage_excludes_quality_hold_backlog", "Backlog for a part under an open quality hold does not count "
     "toward quarter coverage until the hold is released. It is reported in the gap with the reason 'on quality hold'.",
     FINOPS, "FIN-CR-031", ["metric.quarter_coverage", "term.open_quality_hold", "term.gap_reason"],
     ["Credit hold still takes precedence when a line has both."], version="0.1.0", **D)


def main() -> None:
    set_, root = sys.argv[1], sys.argv[2]
    reg = Registry.open(root)
    for domain in (SC, FIN, QA):
        reg.add_domain(domain)
    n = 0
    for spec in OBJECTS:
        if spec["_set"] != set_:
            continue
        reg.upsert(**{k: v for k, v in spec.items() if k != "_set"})
        n += 1
    report = reg.validate()
    errors = [p for p in report.problems if p.severity == "error"]
    print(f"{set_}: wrote {n} objects into {root} · validate ok={report.ok} errors={len(errors)}")
    for p in errors:
        print("  ERROR", p)


if __name__ == "__main__":
    main()
