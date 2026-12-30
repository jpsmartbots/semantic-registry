# SOP-MBR-002 — Primary Relationship and Direct Deposit Standard

| | |
|---|---|
| **Owner** | Retail Banking (SVP, Retail) |
| **Data steward** | Enterprise Data Office |
| **Effective** | 2026-02-01 |
| **Revision** | 2 |
| **Applies to** | Member profiling, growth reporting, retention programs |

## 1. Purpose

Growth targets are set on members who treat Aldermoor as their main bank, not on
total membership. This standard defines that group and the early warning signal
for losing it.

## 2. Definitions

**Direct deposit.** A payroll or benefits credit received by ACH, transaction
type `DD`. Person-to-person transfers and one-off ACH credits are not direct
deposit.

**Primary relationship member** (also called a *PFI member*, for "primary
financial institution"). An active member (SOP-MBR-001) who meets **both** tests:

1. **Income test** — direct deposits totalling at least $500 in the last 35 days.
2. **Spending test** — at least 5 member-initiated debit card purchases (`POS`)
   or bill payments (`BP`) in the last 30 days.

The 35-day income window is deliberate: it always contains at least two pay
dates for a bi-weekly payroll and one for a monthly payroll.

**Direct deposit lapse.** A member with status `A` who received direct deposits
totalling at least $500 between 95 and 36 days ago and has received **no** direct
deposit in the last 35 days. This is Aldermoor's leading indicator of attrition:
payroll has moved to another institution.

## 3. Rules

1. A member with direct deposit but no card or bill-pay usage is not a primary
   relationship member: the money arrives and leaves.
2. Small or irregular ACH credits under the $500 threshold do not satisfy the
   income test.
3. Direct deposit lapse is reported by home branch every Monday. Branch managers
   contact lapsed members within 10 business days.
4. "PFI rate" is primary relationship members divided by active members. Never
   divide by open memberships or by all member records.

## 4. Review

Thresholds are reviewed each January by Retail Banking and Finance.
