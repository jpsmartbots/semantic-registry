#!/usr/bin/env python3
"""Author the governed registry content for the reconciliation demo.

    python build_content.py base  <registry-dir>   # what the build step starts from: the two sources, profiled
    python build_content.py rules <registry-dir>   # what the build step adds: the reconciliation rules (drafts)

Every rule is a plain-language definition plus one set-based SELECT. At run time
recon.py reads the rules from the context engine and executes that SQL: no model.
"""
from __future__ import annotations

import sys

from smartbots_registry import Registry

DOMAIN = "reconciliation"
EDO, FIN = "Enterprise Data Office", "Finance Operations"
TODAY = "2026-12-01"
T = "workspace.recon"
PROFILE = {"source": "Warehouse profile of workspace.recon", "ref": "profiles/workspace.recon.json"}
SOP_SRC = "SOP-FIN-012 Card Settlement to General Ledger Reconciliation (rev 3)"
SOP_REF = "sops/SOP-FIN-012-card-settlement-reconciliation.md"

# ---- the governed fragments, written once and reused by every rule
GL_SEQ = f"(SELECT *, ROW_NUMBER() OVER (PARTITION BY reference_id ORDER BY entry_id) AS posting_seq FROM {T}.gl_entries)"
PAIR = f"{T}.card_settlements s JOIN {GL_SEQ} g ON g.reference_id = s.invoice_number AND g.posting_seq = 1"
AMOUNTS_AGREE = "ABS(s.amount - g.amount) <= 0.01"
SAME_PERIOD = "strftime(s.transaction_date, '%Y-%m') = strftime(g.posting_date, '%Y-%m')"
PAIR_COLS = ("s.transaction_id AS record_id, g.entry_id AS counterpart_id, s.invoice_number AS reference, "
             "s.amount AS settled_amount, g.amount AS posted_amount")

OBJECTS: list[dict] = []


def wh(ref: str) -> list[dict]:
    return [{"platform": "warehouse", "ref": ref}]


def sop(quote: str | None = None) -> dict:
    return {"source": SOP_SRC, "ref": SOP_REF, **({"quote": quote} if quote else {})}


def obj(set_: str, type_: str, name: str, definition: str, *, owner: str, prov: list[dict], **kw) -> None:
    draft = set_ == "rules"
    OBJECTS.append({"_set": set_, "type": type_, "name": name, "definition": definition, "domain": DOMAIN, "owner": owner,
                    "status": "draft" if draft else "approved", "version": "0.1.0" if draft else "1.0.0",
                    "effective_date": TODAY, "target_platforms": ["claude"], "provenance": prov, **kw})


# =============================================================== BASE: the two sources, from the profile
obj("base", "entity", "card_settlement", "A card payment the card processor reports as settled. One row per payment.",
    owner=EDO, prov=[PROFILE], kind="temporal", synonyms=["card settlements", "settlement", "settled card payment"],
    counter_examples=["Not an authorisation: only settled payments appear."],
    source_mappings=wh(f"{T}.card_settlements (one row per settlement; key transaction_id)"))
obj("base", "entity", "gl_entry", "An entry posted to the general ledger.", owner=EDO, prov=[PROFILE], kind="temporal",
    synonyms=["gl entries", "ledger entry", "general ledger entry", "journal line"],
    counter_examples=["A ledger entry is not proof a payment settled: it is what accounting recorded."],
    source_mappings=wh(f"{T}.gl_entries (one row per ledger entry; key entry_id)"))
obj("base", "business_term", "card_type", "The card network a settlement was made on.", owner=EDO, prov=[PROFILE],
    synonyms=["card brand"], references=["entity.card_settlement", "entity.card_network"],
    values=[{"value": "visa", "label": "Visa", "aliases": ["visa"]},
            {"value": "mastercard", "label": "Mastercard", "aliases": ["mc", "master card"]},
            {"value": "amex", "label": "American Express", "aliases": ["american express", "amex"]}],
    source_mappings=wh(f"{T}.card_settlements.card_type"))
obj("base", "business_term", "card_clearing_account", "The ledger account card settlements are posted to.", owner=FIN,
    prov=[PROFILE], synonyms=["card clearing", "clearing account", "account 1100"], references=["entity.gl_entry"],
    values=[{"value": "1100-CARD-CLEARING", "label": "Card clearing", "aliases": ["1100", "card clearing"]}],
    source_mappings=wh(f"{T}.gl_entries.account_code"))



def rel(set_: str, name: str, label: str, inverse: str, subject: str, object_: str, definition: str, join: str, *,
        kind: str, cardinality: str = "many_to_one", prov: list[dict] | None = None, owner: str = EDO) -> None:
    obj(set_, "relationship", name, definition, owner=owner, kind=kind, label=label, prov=prov or [PROFILE],
        relation={"subject": f"entity.{subject}", "object": f"entity.{object_}", "cardinality": cardinality,
                  "inverse_label": inverse},
        references=[f"entity.{subject}", f"entity.{object_}"], source_mappings=wh(f"join: {join}"))


# ---- what each source says about itself (from the profile): two separate clusters, nothing linking them
obj("base", "entity", "merchant", "The business a card payment was made to.", owner=EDO, prov=[PROFILE], kind="factual",
    synonyms=["merchants", "payee"], counter_examples=["Identified by name only: there is no merchant id in either source."],
    source_mappings=wh(f"{T}.card_settlements.merchant_name (no table of its own)"))
obj("base", "entity", "card_network", "The card network a payment was settled on.", owner=EDO, prov=[PROFILE], kind="factual",
    synonyms=["card network", "card networks", "card scheme"],
    source_mappings=wh(f"{T}.card_settlements.card_type (values: see term.card_type)"))
obj("base", "entity", "gl_account", "A general ledger account that entries are posted to.", owner=FIN, prov=[PROFILE],
    kind="factual", synonyms=["ledger account", "gl accounts", "account code"],
    source_mappings=wh(f"{T}.gl_entries.account_code (no table of its own)"))
rel("base", "settlement_paid_to_merchant", "Paid To", "Received", "card_settlement", "merchant",
    "Each settlement is a payment to one merchant.", "card_settlements.merchant_name", kind="factual")
rel("base", "settlement_on_card_network", "Settled On", "Carried", "card_settlement", "card_network",
    "Each settlement is carried by one card network.", "card_settlements.card_type", kind="factual")
rel("base", "gl_entry_posted_to_account", "Posted To", "Holds", "gl_entry", "gl_account",
    "Each ledger entry is posted to one ledger account.", "gl_entries.account_code", kind="factual", owner=FIN)

# =============================================================== RULES: what the build step adds from SOP-FIN-012
obj("rules", "entity", "invoice", "The processor's invoice a card payment settles. It is the one identifier both sources "
    "carry, so it is what links a settlement to its ledger entry.", owner=EDO, kind="factual",
    prov=[sop("The ledger carries the processor's invoice number as its reference."), PROFILE],
    synonyms=["invoices", "invoice number", "reference"],
    counter_examples=["Not the settlement's transaction id, which the ledger never carries."],
    source_mappings=wh(f"{T}.card_settlements.invoice_number = {T}.gl_entries.reference_id (links 56 of 60 settlements)"))
rel("rules", "settlement_settles_invoice", "Settles", "Settled By", "card_settlement", "invoice",
    "Each settlement settles one invoice.", "card_settlements.invoice_number", kind="factual", cardinality="one_to_one",
    prov=[sop(), PROFILE])
rel("rules", "gl_entry_references_invoice", "References", "Referenced By", "gl_entry", "invoice",
    "Each ledger entry carries the invoice number as its reference. More than one entry for an invoice is a duplicate posting.",
    "gl_entries.reference_id", kind="factual", prov=[sop(), PROFILE])
obj("rules", "entity", "reconciliation_break", "A difference between the settlement file and the ledger that reconciliation "
    "reports: an amount mismatch, a timing difference, a missing or unsupported entry, or a duplicate posting.", owner=FIN,
    kind="risk", prov=[sop("Each record falls into exactly one of these")], synonyms=["break", "breaks", "exception", "reconciling item"],
    counter_examples=["A timing difference is reported but is not an open break."],
    source_mappings=wh("derived: the rows returned by rule.recon_* other than rule.recon_matched"))
rel("rules", "break_raised_on_settlement", "Raised On", "Has Break", "reconciliation_break", "card_settlement",
    "A break is raised on the settlement it concerns.", "record_id = card_settlements.transaction_id", kind="risk",
    prov=[sop()], owner=FIN)
rel("rules", "break_raised_on_gl_entry", "Raised On", "Has Break", "reconciliation_break", "gl_entry",
    "A ledger-side break is raised on the ledger entry it concerns.", "record_id = gl_entries.entry_id", kind="risk",
    prov=[sop()], owner=FIN)
obj("rules", "entity", "finance_operations", "The team that owns the reconciliation and reviews every open break at month-end close.",
    owner=FIN, kind="authority", prov=[sop("Reviewed annually by Finance Operations and Internal Audit.")],
    synonyms=["finance ops", "controller"], source_mappings=wh("not in the warehouse: named by SOP-FIN-012"))
rel("rules", "finance_operations_reviews_break", "Reviews", "Reviewed By", "finance_operations", "reconciliation_break",
    "Finance Operations reviews each open break.", "none: organisational", kind="authority", cardinality="one_to_many",
    prov=[sop()], owner=FIN)
obj("rules", "relationship", "settlement_posted_as_gl_entry", "A settlement and a ledger entry are the same payment when "
    "the settlement's invoice number equals the ledger entry's reference.", owner=EDO, kind="process",
    label="Posted As", prov=[sop("A settlement and a ledger entry are the same payment when the settlement's invoice "
                                 "number equals the ledger entry's reference."), PROFILE],
    relation={"subject": "entity.card_settlement", "object": "entity.gl_entry", "cardinality": "one_to_one",
              "inverse_label": "Records"},
    references=["entity.card_settlement", "entity.gl_entry"],
    source_mappings=wh("join: card_settlements.invoice_number = gl_entries.reference_id"))
obj("rules", "business_term", "accounting_period", "The calendar month a record belongs to: the settlement's transaction "
    "date, or the ledger entry's posting date.", owner=FIN, prov=[sop()], synonyms=["period", "posting period", "close period"],
    references=["entity.card_settlement", "entity.gl_entry"],
    counter_examples=["Not the date the file was received."],
    source_mappings=wh("strftime(s.transaction_date, '%Y-%m') for settlements; strftime(g.posting_date, '%Y-%m') for ledger entries"))


def rule(name: str, label: str, definition: str, sql: str, quote: str, synonyms: list[str], counter: list[str] | None = None,
         refs: list[str] | None = None) -> None:
    obj("rules", "business_rule", name, definition, owner=FIN, kind="decision", label=label, prov=[sop(quote)],
        synonyms=synonyms, counter_examples=counter or [],
        references=["entity.card_settlement", "entity.gl_entry", "rel.settlement_posted_as_gl_entry", *(refs or [])],
        source_mappings=wh(sql))


rule("recon_matched", "Matched", "A settlement whose ledger posting has the same reference, an amount within one cent, "
     "and the same accounting period.",
     f"SELECT {PAIR_COLS} FROM {PAIR} WHERE {AMOUNTS_AGREE} AND {SAME_PERIOD}",
     "Same reference, amounts agree, same accounting period.", ["matched", "clean match", "reconciled"],
     ["A settlement is matched once, against the earliest ledger entry for its reference."], ["term.accounting_period"])
rule("recon_amount_mismatch", "Amount Mismatch", "A settlement whose ledger posting has the same reference but an amount "
     "that differs by more than one cent.",
     f"SELECT {PAIR_COLS}, ROUND(s.amount - g.amount, 2) AS difference FROM {PAIR} WHERE NOT {AMOUNTS_AGREE}",
     "Same reference, amounts differ by more than one cent.", ["amount mismatch", "amount break", "value mismatch"],
     ["A difference of one cent or less is rounding, not a mismatch."])
rule("recon_timing_difference", "Timing Difference", "A settlement whose ledger posting has the same reference and an "
     "agreeing amount, but falls in a later accounting period. It clears next month and is reported, not raised.",
     f"SELECT {PAIR_COLS}, g.posting_date AS posted_on FROM {PAIR} WHERE {AMOUNTS_AGREE} AND NOT {SAME_PERIOD}",
     "Not an error: it clears next month. Report it, do not raise an exception.",
     ["timing difference", "timing break", "posted next period", "cut-off difference"],
     ["Not an open break."], ["term.accounting_period"])
rule("recon_missing_in_ledger", "Missing In Ledger", "A settlement with no ledger entry for its reference.",
     f"SELECT s.transaction_id AS record_id, s.invoice_number AS reference, s.amount AS settled_amount "
     f"FROM {T}.card_settlements s WHERE NOT EXISTS (SELECT 1 FROM {T}.gl_entries g WHERE g.reference_id = s.invoice_number)",
     "A settlement with no ledger entry for its reference.", ["missing in ledger", "missing in gl", "unposted settlement"])
rule("recon_ledger_without_settlement", "Ledger Without Settlement", "A ledger entry whose reference appears on no settlement.",
     f"SELECT g.entry_id AS record_id, g.reference_id AS reference, g.amount AS posted_amount "
     f"FROM {T}.gl_entries g WHERE NOT EXISTS (SELECT 1 FROM {T}.card_settlements s WHERE s.invoice_number = g.reference_id)",
     "A ledger entry whose reference appears on no settlement.",
     ["ledger without settlement", "gl without settlement", "gl only", "unsupported ledger entry"])
rule("recon_duplicate_posting", "Duplicate Posting", "A second or later ledger entry for a reference that is already posted.",
     f"SELECT g.entry_id AS record_id, s.transaction_id AS counterpart_id, g.reference_id AS reference, g.amount AS posted_amount "
     f"FROM {GL_SEQ} g LEFT JOIN {T}.card_settlements s ON s.invoice_number = g.reference_id WHERE g.posting_seq > 1",
     "When the ledger holds more than one entry for a reference, the earliest entry is the posting and every later "
     "entry is a duplicate.", ["duplicate posting", "duplicate gl posting", "double posting", "reposted entry"],
     ["The earliest entry is the posting, not a duplicate."])

obj("rules", "metric", "recon_match_rate", "Matched settlements divided by all settlements in the file.", owner=FIN,
    kind="factual", label="Match Rate", prov=[sop("Matched settlements divided by all settlements in the file.")],
    synonyms=["match rate", "reconciliation rate", "auto-match rate"], references=["rule.recon_matched"],
    counter_examples=["Timing differences are not counted as matched."],
    source_mappings=wh(f"SELECT (SELECT COUNT(*) FROM {PAIR} WHERE {AMOUNTS_AGREE} AND {SAME_PERIOD}) * 1.0 / "
                       f"(SELECT COUNT(*) FROM {T}.card_settlements)"))


def main() -> None:
    set_, root = sys.argv[1], sys.argv[2]
    reg = Registry.open(root)
    reg.add_domain(DOMAIN)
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
        print("  ", p)
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
