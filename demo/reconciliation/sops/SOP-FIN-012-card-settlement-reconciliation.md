# SOP-FIN-012 — Card Settlement to General Ledger Reconciliation

| | |
|---|---|
| **Owner** | Finance Operations (Controller) |
| **Data steward** | Enterprise Data Office |
| **Effective** | 2026-01-01 |
| **Revision** | 3 |
| **Applies to** | Month-end close, card clearing account 1100 |

## 1. Purpose

Every card payment the processor settles must appear once in the general
ledger, for the same amount, in the same month. This standard says how the two
are compared and what each kind of difference is called, so that two analysts
reconciling the same month get the same list.

## 2. Sources

**Card settlement file.** One row per settled card payment, from the card
processor (`card_settlements`). The processor's invoice number identifies the
payment.

**General ledger.** Entries posted to the card clearing account
`1100-CARD-CLEARING` (`gl_entries`). The ledger carries the processor's invoice
number as its reference.

## 3. Matching

1. A settlement and a ledger entry are the same payment when the settlement's
   invoice number equals the ledger entry's reference.
2. A settlement is posted once. When the ledger holds more than one entry for a
   reference, the earliest entry is the posting and every later entry is a
   duplicate.
3. Amounts agree when they differ by one cent or less.
4. The accounting period is the calendar month: the settlement's transaction
   date and the ledger entry's posting date.

## 4. Outcomes

Each record falls into exactly one of these:

| Outcome | Meaning |
|---|---|
| Matched | Same reference, amounts agree, same accounting period. |
| Amount mismatch | Same reference, amounts differ by more than one cent. |
| Timing difference | Same reference, amounts agree, but posted in a later accounting period. Not an error: it clears next month. Report it, do not raise an exception. |
| Missing in ledger | A settlement with no ledger entry for its reference. |
| Ledger without settlement | A ledger entry whose reference appears on no settlement. |
| Duplicate posting | A second or later ledger entry for a reference already posted. |

## 5. Measures

**Match rate.** Matched settlements divided by all settlements in the file.

**Open breaks.** Every outcome except Matched and Timing difference.

## 6. Review

Reviewed annually by Finance Operations and Internal Audit.
