#!/usr/bin/env python3
"""Author the governed registry content for the Aldermoor demo.

Writes canonical YAML through the `Registry` authoring API, so every object passes
the same schema the engine serves. Two sets:

    python build_content.py base  <registry-dir>   # what the demo starts with (5 SOPs + warehouse profile)
    python build_content.py build <registry-dir>   # what SOP-LND-007 adds (the safety net for the live build step)

The checked-in YAML under registry-content/ is the output of this script.
"""
from __future__ import annotations

import sys

from smartbots_registry import Registry

DOMAIN = "membership"
EDO = "Enterprise Data Office"
TODAY = "2026-12-01"
T = "workspace.acu"

SOP = {
    "MBR-001": ("SOP-MBR-001 Member Status and Activity Standard (rev 4)", "sops/SOP-MBR-001-member-status-and-activity.md"),
    "MBR-002": ("SOP-MBR-002 Primary Relationship and Direct Deposit Standard (rev 2)", "sops/SOP-MBR-002-primary-relationship-and-direct-deposit.md"),
    "MBR-003": ("SOP-MBR-003 Household and Product Depth Standard (rev 3)", "sops/SOP-MBR-003-household-and-product-depth.md"),
    "MBR-004": ("SOP-MBR-004 Life-Stage Segmentation Standard (rev 1)", "sops/SOP-MBR-004-life-stage-segmentation.md"),
    "DIG-001": ("SOP-DIG-001 Digital Engagement Standard (rev 2)", "sops/SOP-DIG-001-digital-engagement.md"),
    "LND-003": ("SOP-LND-003 Lending Opportunity Standard (rev 2)", "sops/SOP-LND-003-lending-opportunity.md"),
    "LND-007": ("SOP-LND-007 Indirect Lending Membership Standard (rev 1)", "sops/SOP-LND-007-indirect-lending-membership.md"),
}
PROFILE = {"source": "Warehouse profile of workspace.acu (tables, columns, observed values)", "ref": "profiles/workspace.acu.json"}

# ---- the governed predicates, written once and reused in every mapping that needs them
MEMBER_TXN = f"{T}.transactions t JOIN {T}.accounts a ON a.account_id = t.account_id WHERE a.member_id = m.member_id"
ACTIVE = (f"m.status_cd = 'A' AND EXISTS (SELECT 1 FROM {MEMBER_TXN} AND t.initiated_by_cd = 'M' "
          "AND t.txn_date >= CURRENT_DATE - INTERVAL 90 DAY)")
DD_35 = f"(SELECT COALESCE(SUM(t.amount), 0) FROM {MEMBER_TXN} AND t.txn_type_cd = 'DD' AND t.txn_date >= CURRENT_DATE - INTERVAL 35 DAY)"
DD_PRIOR = (f"(SELECT COALESCE(SUM(t.amount), 0) FROM {MEMBER_TXN} AND t.txn_type_cd = 'DD' "
            "AND t.txn_date >= CURRENT_DATE - INTERVAL 95 DAY AND t.txn_date < CURRENT_DATE - INTERVAL 35 DAY)")
SPEND_30 = (f"(SELECT COUNT(*) FROM {MEMBER_TXN} AND t.txn_type_cd IN ('POS', 'BP') AND t.initiated_by_cd = 'M' "
            "AND t.txn_date >= CURRENT_DATE - INTERVAL 30 DAY)")
PFI = f"{ACTIVE} AND {DD_35} >= 500 AND {SPEND_30} >= 5"
LAPSE = f"m.status_cd = 'A' AND {DD_PRIOR} >= 500 AND {DD_35} = 0"
DEPTH = (f"(SELECT COUNT(DISTINCT p.product_family_cd) FROM {T}.accounts a JOIN {T}.products p ON p.product_code = a.product_code "
         "WHERE a.member_id = m.member_id AND a.status_cd = 'OPEN' AND NOT p.is_membership_share)")
DIGITAL = f"EXISTS (SELECT 1 FROM {T}.digital_logins l WHERE l.member_id = m.member_id AND l.login_date >= CURRENT_DATE - INTERVAL 30 DAY)"
MOBILE = (f"EXISTS (SELECT 1 FROM {T}.digital_logins l WHERE l.member_id = m.member_id AND l.platform_cd IN ('IOS', 'AND') "
          "AND l.login_date >= CURRENT_DATE - INTERVAL 30 DAY)")
DIRECT_LOAN = (f"EXISTS (SELECT 1 FROM {T}.accounts a JOIN {T}.loans ln ON ln.account_id = a.account_id "
               "WHERE a.member_id = m.member_id AND a.status_cd = 'OPEN' AND ln.orig_channel_cd = 'D')")
INDIRECT_ONLY = f"m.acq_channel_cd = 'IN' AND m.status_cd = 'A' AND {DEPTH} = 1 AND NOT {DIRECT_LOAN}"

HH_DEPOSITS = (f"(SELECT COALESCE(SUM(a.avg_daily_balance_30d), 0) FROM {T}.accounts a JOIN {T}.products p ON p.product_code = a.product_code "
               f"JOIN {T}.members hm ON hm.member_id = a.member_id WHERE hm.household_id = h.household_id "
               "AND p.product_type_cd = 'DEP' AND a.status_cd = 'OPEN')")
LENDING_READY = (f"EXISTS (SELECT 1 FROM {T}.members m WHERE m.household_id = h.household_id AND {PFI}) "
                 f"AND NOT EXISTS (SELECT 1 FROM {T}.accounts a JOIN {T}.products p ON p.product_code = a.product_code "
                 f"JOIN {T}.members hm ON hm.member_id = a.member_id WHERE hm.household_id = h.household_id "
                 "AND a.status_cd = 'OPEN' AND p.product_family_cd IN ('AUT', 'PER', 'HEL', 'MTG')) "
                 f"AND NOT EXISTS (SELECT 1 FROM {T}.members hm WHERE hm.household_id = h.household_id AND hm.status_cd IN ('R', 'W')) "
                 f"AND {HH_DEPOSITS} >= 5000")
LENDING_TIER = f"CASE WHEN {HH_DEPOSITS} >= 25000 THEN '1' WHEN {HH_DEPOSITS} >= 10000 THEN '2' ELSE '3' END"

OBJECTS: list[dict] = []


def wh(ref: str) -> list[dict]:
    return [{"platform": "warehouse", "ref": ref}]


def sop(code: str, quote: str | None = None) -> dict:
    source, ref = SOP[code]
    return {"source": source, "ref": ref, **({"quote": quote} if quote else {})}


def obj(set_: str, type_: str, name: str, definition: str, *, owner: str, prov: list[dict], status: str = "approved",
        version: str = "1.0.0", **kw) -> None:
    OBJECTS.append({"_set": set_, "type": type_, "name": name, "definition": definition, "domain": DOMAIN, "owner": owner,
                    "status": status, "version": version, "effective_date": TODAY, "target_platforms": ["claude"],
                    "provenance": prov, **kw})


def entity(set_, name, definition, table, key, *, kind="factual", owner=EDO, prov=None, **kw):
    obj(set_, "entity", name, definition, kind=kind, owner=owner, prov=prov or [PROFILE],
        source_mappings=wh(f"{T}.{table} (one row per {name.replace('_', ' ')}; key {key})"), **kw)


def rel(set_, name, label, definition, subject, object_, cardinality, join, *, kind="factual", inverse=None, prov=None, **kw):
    relation = {"subject": f"entity.{subject}", "object": f"entity.{object_}", "cardinality": cardinality,
                **({"inverse_label": inverse} if inverse else {})}
    obj(set_, "relationship", name, definition, label=label, kind=kind, owner=EDO, prov=prov or [PROFILE], relation=relation,
        references=[f"entity.{subject}", f"entity.{object_}"], source_mappings=wh(f"join: {join}"), **kw)


# =============================================================== BASE: entities (from the warehouse profile)
entity("base", "member", "A person who holds, or has held, a Membership Share Savings account with the credit union. "
       "One record per person, whatever their status.", "members", "member_id",
       synonyms=["members", "membership", "member record"],
       counter_examples=["A member record is not necessarily an active member: closed, dormant and charged-off members keep their record.",
                         "A joint owner on someone else's account is a member only if they hold their own membership share."],
       prov=[PROFILE, sop("MBR-001")])
entity("base", "household", "Members who share a residence, linked in the core system by a household id. "
       "Campaigns are sized and mailed per household.", "households", "household_id",
       synonyms=["households", "family unit"],
       counter_examples=["Households are not members: 5,000 member records fall into roughly 3,200 households."],
       prov=[PROFILE, sop("MBR-003")])
entity("base", "account", "A deposit or loan account. Each account has one primary owner and optionally one joint owner.",
       "accounts", "account_id", synonyms=["accounts", "share", "sub-account"],
       counter_examples=["An account is not a product: a member can hold several accounts of the same product family."])
entity("base", "product", "A deposit or loan product the credit union offers, grouped into product families.", "products",
       "product_code", synonyms=["products", "product catalog"])
entity("base", "transaction", "A monetary posting to an account, tagged with its type and with who initiated it "
       "(the member or the system).", "transactions", "txn_id", kind="temporal", synonyms=["transactions", "postings", "activity"],
       counter_examples=["Not every transaction is member activity: dividends, fees and externally pulled loan payments are system postings."],
       prov=[PROFILE, sop("MBR-001")])
entity("base", "loan", "The lending detail for a loan account: original amount, how it was originated and days past due.",
       "loans", "account_id (same key as its account)", synonyms=["loans", "loan record"])
entity("base", "branch", "A physical branch. Every member has one home branch, grouped into regions.", "branches", "branch_id",
       synonyms=["branches", "home branch", "location"])
entity("base", "digital_login", "One record per member, per day, per platform on which the member authenticated to online or "
       "mobile banking.", "digital_logins", "member_id + login_date + platform_cd", kind="temporal",
       synonyms=["logins", "digital sessions", "online banking logins"],
       counter_examples=["A login row is not a session count: session_count holds the number of sessions that day."],
       prov=[PROFILE, sop("DIG-001")])

# =============================================================== BASE: relationships (the knowledge graph)
rel("base", "member_belongs_to_household", "belongs to", "Each member belongs to exactly one household.", "member", "household",
    "many_to_one", "members.household_id = households.household_id", inverse="has member")
rel("base", "member_owns_account", "owns (primary)", "The member who is the primary owner of an account. Product depth and "
    "activity are credited to the primary owner only.", "member", "account", "one_to_many", "accounts.member_id = members.member_id",
    inverse="primary owner", kind="authority", prov=[PROFILE, sop("MBR-003")])
rel("base", "member_jointly_holds_account", "jointly holds", "A second member named as joint owner on an account. Joint "
    "ownership does not credit the product or its activity to the joint owner.", "member", "account", "one_to_many",
    "accounts.joint_member_id = members.member_id", inverse="joint owner", kind="authority", prov=[PROFILE, sop("MBR-003")])
rel("base", "account_is_of_product", "is of product", "The product an account was opened under.", "account", "product",
    "many_to_one", "accounts.product_code = products.product_code", inverse="has accounts")
rel("base", "transaction_posts_to_account", "posts to", "The account a transaction posted to.", "transaction", "account",
    "many_to_one", "transactions.account_id = accounts.account_id", inverse="has transactions", kind="temporal")
rel("base", "loan_details_account", "details", "The lending detail record for a loan account.", "loan", "account", "one_to_one",
    "loans.account_id = accounts.account_id", inverse="has loan detail")
rel("base", "member_home_branch", "home branch", "The branch a member is assigned to for service and outreach.", "member",
    "branch", "many_to_one", "members.home_branch_id = branches.branch_id", inverse="serves")
rel("base", "member_logged_in", "logged in", "Digital logins made by a member.", "member", "digital_login", "one_to_many",
    "digital_logins.member_id = members.member_id", inverse="by member", kind="temporal")

# =============================================================== BASE: terms
MX, RB, MI, DB = "Member Experience", "Retail Banking", "Member Insights", "Digital Banking"

obj("base", "business_term", "membership_status", "The core system status code on the member record. It says whether the "
    "membership is open, not whether the member is active.", owner=MX, prov=[sop("MBR-001"), PROFILE],
    synonyms=["member status", "status code", "status"], references=["entity.member"],
    values=[{"value": "A", "label": "Open", "aliases": ["open", "good standing", "active status"]},
            {"value": "D", "label": "Dormant", "aliases": ["dormant", "inactive 12 months"]},
            {"value": "R", "label": "Restricted", "aliases": ["restricted", "on hold", "frozen"]},
            {"value": "C", "label": "Closed", "aliases": ["closed"]},
            {"value": "W", "label": "Charged off", "aliases": ["charged off", "charge-off", "written off"]}],
    counter_examples=["Status A means the membership is open. It does not mean the member is active."],
    source_mappings=wh(f"{T}.members.status_cd"))
obj("base", "business_term", "open_membership", "A member whose membership status is A, D or R: the population that is "
    "legally a member today. Used for regulatory membership counts only.", owner=MX, prov=[sop("MBR-001")],
    synonyms=["open members", "total membership", "regulatory membership"],
    references=["entity.member", "term.membership_status"],
    counter_examples=["Not the active base: includes dormant and restricted members.", "Excludes closed (C) and charged-off (W) members."],
    source_mappings=wh(f"{T}.members m WHERE m.status_cd IN ('A', 'D', 'R')"))
obj("base", "business_term", "member_initiated_transaction", "A transaction the member caused: card purchase, ATM "
    "withdrawal, bill payment, transfer, deposit, or payroll direct deposit.", owner=MX, prov=[sop("MBR-001")],
    synonyms=["member activity", "member-initiated activity", "member transaction"],
    references=["entity.transaction", "term.transaction_type"],
    counter_examples=["Dividends, interest and fees are system transactions.",
                      "A loan payment pulled by ACH from another bank is a system transaction, not member activity."],
    source_mappings=wh(f"{T}.transactions t WHERE t.initiated_by_cd = 'M'"))
obj("base", "business_term", "transaction_type", "The type code on a transaction.", owner=MX, prov=[sop("MBR-001"), PROFILE],
    synonyms=["txn type", "transaction code"], references=["entity.transaction"],
    values=[{"value": "DD", "label": "Direct deposit", "aliases": ["direct deposit", "payroll", "paycheck"]},
            {"value": "POS", "label": "Debit card purchase", "aliases": ["card purchase", "debit card", "point of sale", "swipe"]},
            {"value": "BP", "label": "Bill payment", "aliases": ["bill pay", "bill payment"]},
            {"value": "ATM", "label": "ATM withdrawal", "aliases": ["atm", "cash withdrawal"]},
            {"value": "XFR", "label": "Transfer", "aliases": ["transfer"]},
            {"value": "DEP", "label": "Deposit", "aliases": ["deposit", "mobile deposit", "branch deposit"]},
            {"value": "DIV", "label": "Dividend", "aliases": ["dividend", "interest paid"]},
            {"value": "FEE", "label": "Fee", "aliases": ["fee", "service charge"]},
            {"value": "LPE", "label": "External loan payment", "aliases": ["loan payment", "external loan payment", "ach loan payment"]}],
    source_mappings=wh(f"{T}.transactions.txn_type_cd"))
obj("base", "business_term", "active_member", "A member with status A and at least one member-initiated transaction, on "
    "an account where they are the primary owner, in the last 90 days.", owner=MX,
    prov=[sop("MBR-001", "Status A in the core system means the membership is open. It does not mean the member is active.")],
    synonyms=["active base", "engaged membership", "active membership", "engaged members"],
    references=["entity.member", "entity.transaction", "term.membership_status", "term.member_initiated_transaction",
                "rule.active_requires_member_activity", "rule.system_transactions_are_not_activity"],
    counter_examples=["Not status A alone: about one in four open memberships has no member-initiated activity in the last 90 days.",
                      "Dividends, fees and loan payments pulled from another bank do not make a member active.",
                      "Activity on an account the person only jointly holds does not count.",
                      "Dormant, restricted, closed and charged-off members are never active."],
    source_mappings=wh(f"{T}.members m WHERE {ACTIVE}"))
obj("base", "business_term", "direct_deposit", "A payroll or benefits credit received by ACH, transaction type DD.",
    owner=RB, prov=[sop("MBR-002")], synonyms=["payroll deposit", "paycheck deposit", "DD"],
    references=["entity.transaction", "term.transaction_type"],
    counter_examples=["Person-to-person transfers and one-off ACH credits are not direct deposit."],
    source_mappings=wh(f"{T}.transactions t WHERE t.txn_type_cd = 'DD'"))
obj("base", "business_term", "primary_relationship_member", "An active member who uses the credit union as their main "
    "bank: direct deposits of at least $500 in the last 35 days AND at least 5 member-initiated debit card purchases or bill "
    "payments in the last 30 days.", owner=RB, label="Primary Relationship Member",
    prov=[sop("MBR-002", "A member with direct deposit but no card or bill-pay usage is not a primary relationship member: the money arrives and leaves.")],
    synonyms=["PFI member", "PFI", "primary financial institution", "primary member", "main bank member", "primary relationship"],
    references=["term.active_member", "term.direct_deposit", "rule.primary_relationship_needs_income_and_spending"],
    counter_examples=["Direct deposit alone does not qualify.", "ACH credits under the $500 threshold do not satisfy the income test.",
                      "Must be an active member first."],
    source_mappings=wh(f"{T}.members m WHERE {PFI}"))
obj("base", "business_term", "direct_deposit_lapse", "A member with status A who received direct deposits of at least $500 "
    "between 95 and 36 days ago and none in the last 35 days. The leading indicator of attrition: payroll has moved elsewhere.",
    owner=RB, prov=[sop("MBR-002")],
    synonyms=["direct deposit stopped", "lapsed direct deposit", "payroll moved", "at-risk member", "attrition risk", "at risk"],
    references=["entity.member", "term.direct_deposit", "rule.lapse_reported_by_home_branch"],
    counter_examples=["Not a closed or dormant member: the membership is still open, which is why it is still recoverable.",
                      "A member who never had direct deposit cannot lapse."],
    source_mappings=wh(f"{T}.members m WHERE {LAPSE}"))
obj("base", "business_term", "product_family", "The grouping of products used for product depth and cross-sell.", owner=MI,
    prov=[sop("MBR-003"), PROFILE], synonyms=["product group", "product line", "family"], references=["entity.product"],
    values=[{"value": "SAV", "label": "Savings", "aliases": ["savings", "share savings"]},
            {"value": "CHK", "label": "Checking", "aliases": ["checking", "share draft", "checking account"]},
            {"value": "MMA", "label": "Money market", "aliases": ["money market"]},
            {"value": "CD", "label": "Certificates", "aliases": ["certificate", "share certificate", "cd", "term deposit"]},
            {"value": "CC", "label": "Credit card", "aliases": ["credit card", "visa", "card"]},
            {"value": "AUT", "label": "Auto loan", "aliases": ["auto loan", "car loan", "vehicle loan"]},
            {"value": "PER", "label": "Personal loan", "aliases": ["personal loan", "signature loan", "unsecured loan"]},
            {"value": "HEL", "label": "Home equity", "aliases": ["home equity", "heloc"]},
            {"value": "MTG", "label": "Mortgage", "aliases": ["mortgage", "first mortgage", "home loan"]}],
    source_mappings=wh(f"{T}.products.product_family_cd (product_type_cd: DEP = deposit, LN = loan)"))
obj("base", "business_term", "membership_share", "The Membership Share Savings account every member must hold. A condition "
    "of membership, not a product choice.", owner=MI, prov=[sop("MBR-003")],
    synonyms=["share account", "base share", "membership savings", "par share"], references=["entity.product", "entity.account"],
    counter_examples=["Never counted in product depth."], source_mappings=wh(f"{T}.products p WHERE p.is_membership_share"))
obj("base", "business_term", "product_depth", "For a member, the number of distinct product families in which they hold at "
    "least one open account as primary owner, excluding the membership share.", owner=MI,
    prov=[sop("MBR-003", "Including it inflates depth by exactly one for every member and hides single-service members.")],
    synonyms=["products per member", "product penetration", "cross-sell depth", "relationship depth", "services per member"],
    references=["entity.member", "entity.account", "entity.product", "term.product_family", "term.membership_share",
                "rule.depth_counts_families_not_accounts", "rule.depth_excludes_membership_share", "rule.depth_primary_owner_only"],
    counter_examples=["Not a count of accounts: two checking accounts are one family.", "The membership share is excluded.",
                      "Joint ownership does not count.", "Closed and dormant accounts do not count."],
    source_mappings=wh(f"per member m: {DEPTH}"))
obj("base", "business_term", "deposit_balance", "The 30-day average daily balance of a member's open deposit accounts.",
    owner=MI, prov=[sop("MBR-003")], synonyms=["deposits", "deposit relationship", "average balance", "balances"],
    references=["entity.account", "entity.product", "rule.deposits_use_average_daily_balance"],
    counter_examples=["Not current_balance: point-in-time balances swing with pay cycles.", "Loan balances are not deposits."],
    source_mappings=wh(f"SUM(a.avg_daily_balance_30d) FROM {T}.accounts a JOIN {T}.products p ON p.product_code = a.product_code "
                       "WHERE p.product_type_cd = 'DEP' AND a.status_cd = 'OPEN'"))
obj("base", "business_term", "life_stage", "The member's life-stage segment, stored on the member record and recalculated "
    "monthly from age.", owner=MI, prov=[sop("MBR-004"), PROFILE],
    synonyms=["life stage segment", "segment", "member segment", "age segment"], references=["entity.member"],
    values=[{"value": "SO", "label": "Starting Out", "aliases": ["starting out", "young adults", "early career", "18-29"]},
            {"value": "BL", "label": "Building", "aliases": ["building", "young families", "builders", "30-44"]},
            {"value": "ES", "label": "Established", "aliases": ["established", "peak earners", "mid-life", "45-59"]},
            {"value": "RT", "label": "Retirement", "aliases": ["retirement", "retirees", "seniors", "pre-retirees", "60 plus"]}],
    counter_examples=["Generation names (Gen Z, Millennial, Gen X, Boomer) are not segments here.",
                      "Do not recompute from birth date: use the stored code."],
    source_mappings=wh(f"{T}.members.life_stage_cd"))
obj("base", "business_term", "digital_platform", "Where a digital login happened.", owner=DB, prov=[sop("DIG-001"), PROFILE],
    synonyms=["platform", "digital channel", "device"], references=["entity.digital_login"],
    values=[{"value": "IOS", "label": "iPhone app", "aliases": ["iphone", "ios", "apple"]},
            {"value": "AND", "label": "Android app", "aliases": ["android"]},
            {"value": "WEB", "label": "Online banking (browser)", "aliases": ["web", "online banking", "browser", "desktop"]}],
    counter_examples=["Mobile means IOS or AND together; WEB is not mobile."],
    source_mappings=wh(f"{T}.digital_logins.platform_cd"))
obj("base", "business_term", "digitally_active_member", "An active member with at least one digital login in the last 30 "
    "days, on any platform.", owner=DB, prov=[sop("DIG-001", "Enrolment is not engagement.")],
    synonyms=["digital active", "digital user", "digitally engaged", "online banking user", "digitally active"],
    references=["term.active_member", "entity.digital_login", "rule.enrolment_is_not_engagement"],
    counter_examples=["Enrolled but never logged in is not digitally active.", "Count members, not logins or sessions."],
    source_mappings=wh(f"{T}.members m WHERE {ACTIVE} AND {DIGITAL}"))
obj("base", "business_term", "mobile_active_member", "A digitally active member with at least one login on the iPhone or "
    "Android app in the last 30 days.", owner=DB, prov=[sop("DIG-001")], synonyms=["mobile user", "mobile active", "app user"],
    references=["term.digitally_active_member", "term.digital_platform"],
    counter_examples=["Browser-only users are digitally active but not mobile active."],
    source_mappings=wh(f"{T}.members m WHERE {ACTIVE} AND {MOBILE}"))

# =============================================================== BASE: rules
def rule(set_, name, definition, code, owner, refs, counter=None, quote=None, status="approved", version="1.0.0"):
    obj(set_, "business_rule", name, definition, kind="decision", owner=owner, prov=[sop(code, quote)], references=refs,
        counter_examples=counter or [], status=status, version=version)


rule("base", "active_requires_member_activity", "When counting or listing active members, require status A AND a "
     "member-initiated transaction in the last 90 days on an account the member primarily owns. Never substitute status A.",
     "MBR-001", MX, ["term.active_member", "term.membership_status", "term.member_initiated_transaction"],
     ["No exception for new members: a membership opened this month with no transaction is not yet active."])
rule("base", "system_transactions_are_not_activity", "Dividends, interest, fees and loan payments pulled from another "
     "institution (initiated_by_cd = 'S') never count as member activity.", "MBR-001", MX,
     ["term.member_initiated_transaction", "entity.transaction"],
     ["A member whose only activity is an externally pulled loan payment is not active."])
rule("base", "primary_relationship_needs_income_and_spending", "A primary relationship member must pass both the income "
     "test (direct deposits of $500 or more in 35 days) and the spending test (5 or more card purchases or bill payments in 30 "
     "days). PFI rate is primary relationship members divided by active members.", "MBR-002", RB,
     ["term.primary_relationship_member", "term.direct_deposit", "term.active_member"],
     ["Never divide by open memberships or by all member records."])
rule("base", "lapse_reported_by_home_branch", "Direct deposit lapse is reported by the member's home branch every Monday; "
     "branch managers contact lapsed members within 10 business days.", "MBR-002", RB,
     ["term.direct_deposit_lapse", "entity.branch", "rel.member_home_branch"])
rule("base", "depth_counts_families_not_accounts", "Product depth counts distinct product families, not accounts.", "MBR-003",
     MI, ["term.product_depth", "term.product_family"], ["Two checking accounts are one family."])
rule("base", "depth_excludes_membership_share", "The membership share is excluded from product depth.", "MBR-003", MI,
     ["term.product_depth", "term.membership_share"],
     ["Including it inflates depth by exactly one for every member."])
rule("base", "depth_primary_owner_only", "Product depth credits a product to the primary owner only; closed and dormant "
     "accounts do not count.", "MBR-003", MI, ["term.product_depth", "rel.member_owns_account", "rel.member_jointly_holds_account"])
rule("base", "deposits_use_average_daily_balance", "Profiling and tiering use the 30-day average daily balance, never the "
     "point-in-time balance.", "MBR-003", MI, ["term.deposit_balance", "entity.account"])
rule("base", "campaigns_sized_per_household", "Campaigns are sized and mailed per household. Households served counts "
     "distinct households with at least one active member.", "MBR-003", MI, ["entity.household", "term.active_member"])
rule("base", "use_stored_life_stage", "Always use the stored life-stage code; do not recompute segments from birth date. "
     "Segment profiles are reported for active members unless stated otherwise.", "MBR-004", MI,
     ["term.life_stage", "term.active_member"], ["Generation names must not appear in board or regulatory reporting."])
rule("base", "enrolment_is_not_engagement", "Digital adoption counts members who logged in during the last 30 days, not "
     "members who are enrolled. Adoption rate is digitally active members divided by active members.", "DIG-001", DB,
     ["term.digitally_active_member", "term.active_member"])

# =============================================================== BASE: metrics
def metric(set_, name, label, definition, code, owner, sql, refs, synonyms, counter=None, status="approved", version="1.0.0"):
    obj(set_, "metric", name, definition, label=label, kind="factual", owner=owner, prov=[sop(code)], references=refs,
        synonyms=synonyms, counter_examples=counter or [], source_mappings=wh(sql), status=status, version=version)


metric("base", "active_members", "Active Members", "The number of active members as of today.", "MBR-001", MX,
       f"SELECT COUNT(*) FROM {T}.members m WHERE {ACTIVE}", ["term.active_member", "rule.active_requires_member_activity"],
       ["active member count", "number of active members", "how many active members"],
       ["Not COUNT(*) of members and not the count of status A."])
metric("base", "open_memberships", "Open Memberships", "The number of open memberships (status A, D or R): the regulatory "
       "membership count.", "MBR-001", MX, f"SELECT COUNT(*) FROM {T}.members m WHERE m.status_cd IN ('A', 'D', 'R')",
       ["term.open_membership"], ["total members", "membership count", "regulatory member count"],
       ["Not the active base."])
metric("base", "primary_relationship_members", "Primary Relationship Members", "The number of primary relationship (PFI) "
       "members as of today.", "MBR-002", RB, f"SELECT COUNT(*) FROM {T}.members m WHERE {PFI}",
       ["term.primary_relationship_member", "rule.primary_relationship_needs_income_and_spending"],
       ["PFI members", "PFI count", "primary member count"])
metric("base", "pfi_rate", "PFI Rate", "Primary relationship members divided by active members.", "MBR-002", RB,
       f"SELECT COUNT(*) FILTER (WHERE {DD_35} >= 500 AND {SPEND_30} >= 5) * 1.0 / COUNT(*) FROM {T}.members m WHERE {ACTIVE}",
       ["term.primary_relationship_member", "term.active_member", "rule.primary_relationship_needs_income_and_spending"],
       ["primary relationship rate", "PFI penetration", "share of primary members"],
       ["The denominator is active members, never open memberships or all records."])
metric("base", "direct_deposit_lapse_members", "Direct Deposit Lapse Members", "The number of members whose direct deposit "
       "has lapsed: the weekly attrition watch list.", "MBR-002", RB, f"SELECT COUNT(*) FROM {T}.members m WHERE {LAPSE}",
       ["term.direct_deposit_lapse", "rule.lapse_reported_by_home_branch"],
       ["lapsed members", "at-risk members", "attrition watch list", "members at risk"])
metric("base", "average_product_depth", "Average Product Depth", "Average product depth across active members.", "MBR-003",
       MI, f"SELECT AVG({DEPTH}) FROM {T}.members m WHERE {ACTIVE}",
       ["term.product_depth", "term.active_member", "rule.depth_counts_families_not_accounts",
        "rule.depth_excludes_membership_share", "rule.depth_primary_owner_only"],
       ["average products per member", "cross-sell ratio", "average depth"],
       ["Not accounts divided by members."])
metric("base", "households_served", "Households Served", "Distinct households with at least one active member.", "MBR-003",
       MI, f"SELECT COUNT(DISTINCT m.household_id) FROM {T}.members m WHERE {ACTIVE}",
       ["entity.household", "term.active_member", "rule.campaigns_sized_per_household"],
       ["household count", "number of households", "active households"])
metric("base", "digital_adoption_rate", "Digital Adoption Rate", "Digitally active members divided by active members.",
       "DIG-001", DB, f"SELECT COUNT(*) FILTER (WHERE {DIGITAL}) * 1.0 / COUNT(*) FROM {T}.members m WHERE {ACTIVE}",
       ["term.digitally_active_member", "term.active_member", "rule.enrolment_is_not_engagement"],
       ["digital adoption", "digital penetration", "share of digitally active members"])
metric("base", "total_deposit_balance", "Total Deposit Balance", "Total deposits, as the 30-day average daily balance of "
       "open deposit accounts.", "MBR-003", MI,
       f"SELECT SUM(a.avg_daily_balance_30d) FROM {T}.accounts a JOIN {T}.products p ON p.product_code = a.product_code "
       "WHERE p.product_type_cd = 'DEP' AND a.status_cd = 'OPEN'",
       ["term.deposit_balance", "rule.deposits_use_average_daily_balance"], ["total deposits", "deposit base"],
       ["Not SUM(current_balance)."])

# =============================================================== BASE: lending opportunity (SOP-LND-003)
CL = "Consumer Lending"
obj("base", "business_term", "household_deposits", "The 30-day average daily balance of all open deposit accounts held by "
    "the members of a household.", owner=CL, prov=[sop("LND-003")],
    synonyms=["household deposit balance", "household balances", "deposits per household"],
    references=["entity.household", "term.deposit_balance", "rule.deposits_use_average_daily_balance"],
    counter_examples=["Not one member's balance: all members of the household are summed.", "Loan balances are not deposits."],
    source_mappings=wh(f"per household h: {HH_DEPOSITS}"))
obj("base", "business_term", "lending_ready_household", "A household worth a lending conversation: at least one primary "
    "relationship member, no open auto loan, personal loan, home equity line or mortgage with the credit union, no "
    "restricted or charged-off member, and household deposits of $5,000 or more.", owner=CL,
    prov=[sop("LND-003", "This is a targeting rule. It is not a credit decision and not a statistical propensity score.")],
    synonyms=["lending ready household", "lending opportunity household", "loan-ready household", "loan prospects",
              "loan candidates", "lending prospects", "households likely to take a loan", "households likely to borrow",
              "lending opportunity"],
    references=["entity.household", "term.primary_relationship_member", "term.household_deposits",
                "term.lending_opportunity_tier", "rule.lending_outreach_per_household",
                "rule.lending_ready_is_not_approval"],
    counter_examples=["Not a credit approval and not a propensity score: a rule-based shortlist.",
                      "A household that already has an auto loan, personal loan, home equity line or mortgage here is excluded.",
                      "A credit card alone does not exclude the household.",
                      "A household with no primary relationship member is excluded, whatever its balance."],
    source_mappings=wh(f"{T}.households h WHERE {LENDING_READY}"))
obj("base", "business_term", "lending_opportunity_tier", "The rank of a lending-ready household by household deposits.",
    owner=CL, prov=[sop("LND-003")], synonyms=["opportunity tier", "lending tier", "loan opportunity tier"],
    references=["term.lending_ready_household", "term.household_deposits"],
    values=[{"value": "1", "label": "Priority", "aliases": ["priority", "tier 1", "top tier", "$25,000 or more"]},
            {"value": "2", "label": "Standard", "aliases": ["standard", "tier 2", "$10,000 to $24,999"]},
            {"value": "3", "label": "Nurture", "aliases": ["nurture", "tier 3", "$5,000 to $9,999"]}],
    counter_examples=["Only lending-ready households have a tier."],
    source_mappings=wh(f"per lending-ready household h: {LENDING_TIER}"))
rule("base", "lending_outreach_per_household", "Lending outreach is made per household, never per member. Outreach lists "
     "are ordered by household deposits, highest first, and report the tier.", "LND-003", CL,
     ["term.lending_ready_household", "term.lending_opportunity_tier", "entity.household"])
rule("base", "lending_ready_is_not_approval", "Being lending-ready is not approval: every application goes through "
     "underwriting. Lists are rebuilt on the day they are used.", "LND-003", CL, ["term.lending_ready_household"])
metric("base", "lending_ready_households", "Lending Ready Household Count", "The number of lending-ready households.",
       "LND-003", CL, f"SELECT COUNT(*) FROM {T}.households h WHERE {LENDING_READY}",
       ["term.lending_ready_household", "rule.lending_outreach_per_household"],
       ["number of lending-ready households", "lending opportunity count", "how many lending-ready households"])

# =============================================================== BUILD STEP: what SOP-LND-007 adds (drafts)
LND = "Consumer Lending"
D = dict(status="draft", version="0.1.0")
entity("build", "dealer", "An auto dealership that has signed the indirect lending agreement and originates auto loans on "
       "the credit union's behalf.", "dealers", "dealer_id", owner=LND, prov=[sop("LND-007"), PROFILE],
       synonyms=["dealers", "dealership", "auto dealer", "indirect dealer"], **D)
rel("build", "member_acquired_through_dealer", "acquired through", "The dealer that originated an indirect member's "
    "relationship with the credit union.", "member", "dealer", "many_to_one", "members.orig_dealer_id = dealers.dealer_id",
    inverse="originated member", kind="process", prov=[sop("LND-007"), PROFILE], **D)
rel("build", "loan_originated_by_dealer", "originated by", "The dealer that originated an indirect loan.", "loan", "dealer",
    "many_to_one", "loans.dealer_id = dealers.dealer_id (only when loans.orig_channel_cd = 'I')", inverse="originated loan",
    kind="process", prov=[sop("LND-007"), PROFILE], **D)
obj("build", "business_term", "acquisition_channel", "How the member first joined the credit union.", owner=LND,
    prov=[sop("LND-007"), PROFILE], synonyms=["join channel", "origination channel", "how they joined", "channel"],
    references=["entity.member"],
    values=[{"value": "BR", "label": "Branch", "aliases": ["branch", "walk-in", "in person"]},
            {"value": "ON", "label": "Online", "aliases": ["online", "digital", "web application"]},
            {"value": "IN", "label": "Indirect", "aliases": ["indirect", "dealer", "indirect lending"]},
            {"value": "SG", "label": "Select employer group", "aliases": ["seg", "employer", "workplace", "select employer group"]},
            {"value": "RF", "label": "Member referral", "aliases": ["referral", "refer-a-friend", "member referral"]}],
    source_mappings=wh(f"{T}.members.acq_channel_cd"), **D)
obj("build", "business_term", "indirect_member", "A member whose acquisition channel is Indirect: they joined because a "
    "dealer arranged their auto loan with the credit union.", owner=LND,
    prov=[sop("LND-007", "These members were never asked to choose Aldermoor, and most hold nothing but the loan.")],
    synonyms=["indirect members", "dealer member", "dealer-originated member", "indirect lending member"],
    references=["entity.member", "entity.dealer", "term.acquisition_channel", "rel.member_acquired_through_dealer",
                "rule.report_indirect_members_separately"],
    counter_examples=["Still a member: included in regulatory membership counts.",
                      "Not every member with an auto loan: only those who joined through a dealer."],
    source_mappings=wh(f"{T}.members m WHERE m.acq_channel_cd = 'IN'"), **D)
obj("build", "business_term", "indirect_only_member", "An indirect member with open membership whose product depth is "
    "exactly 1 (the dealer-originated auto loan) and who holds no loan originated directly with the credit union.", owner=LND,
    prov=[sop("LND-007")], synonyms=["indirect only", "loan-only member", "single-service indirect member"],
    references=["term.indirect_member", "term.product_depth", "entity.loan", "rule.indirect_only_is_not_active_by_default"],
    counter_examples=["An indirect member who has opened checking is no longer indirect-only.",
                      "Not active unless they meet the activity test: loan payments pulled from another bank do not count."],
    source_mappings=wh(f"{T}.members m WHERE {INDIRECT_ONLY}"), **D)
obj("build", "business_term", "converted_indirect_member", "An indirect member who has become a primary relationship member.",
    owner=LND, prov=[sop("LND-007")], synonyms=["converted indirect", "indirect conversion", "converted dealer member"],
    references=["term.indirect_member", "term.primary_relationship_member"],
    counter_examples=["Opening one extra account is not conversion: the member must meet the primary relationship tests."],
    source_mappings=wh(f"{T}.members m WHERE m.acq_channel_cd = 'IN' AND {PFI}"), **D)
rule("build", "report_indirect_members_separately", "Engagement and growth reporting must show indirect members separately "
     "from members acquired through other channels. Dealer program reviews report conversion by originating dealer.", "LND-007",
     LND, ["term.indirect_member", "term.acquisition_channel", "entity.dealer"], **D)
rule("build", "indirect_only_is_not_active_by_default", "An indirect-only member is not an active member unless they meet "
     "the activity test. Loan payments pulled from another bank do not count as member activity.", "LND-007", LND,
     ["term.indirect_only_member", "term.active_member", "rule.system_transactions_are_not_activity"], **D)
metric("build", "indirect_conversion_rate", "Indirect Conversion Rate", "Converted indirect members divided by indirect "
       "members with open (status A) membership.", "LND-007", LND,
       f"SELECT COUNT(*) FILTER (WHERE {PFI}) * 1.0 / COUNT(*) FROM {T}.members m WHERE m.acq_channel_cd = 'IN' AND m.status_cd = 'A'",
       ["term.converted_indirect_member", "term.indirect_member", "rule.report_indirect_members_separately"],
       ["indirect conversion", "dealer conversion rate", "indirect to primary conversion"],
       ["The denominator is indirect members with status A, not all indirect member records."], **D)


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
        print("  ERROR", p)


if __name__ == "__main__":
    main()
