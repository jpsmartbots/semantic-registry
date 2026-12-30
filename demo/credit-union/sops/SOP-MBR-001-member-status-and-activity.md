# SOP-MBR-001 — Member Status and Activity Standard

| | |
|---|---|
| **Owner** | Member Experience (VP, Member Experience) |
| **Data steward** | Enterprise Data Office |
| **Effective** | 2026-01-15 |
| **Revision** | 4 |
| **Applies to** | All reporting, analytics and marketing that counts or lists members |

## 1. Purpose

Aldermoor reports "members" to the board, to regulators and in marketing. In 2025
three different member counts were presented in the same quarter because each
team counted a different thing. This standard fixes one meaning for each term.

## 2. Definitions

**Member.** A person who holds, or has held, a Membership Share Savings account
with Aldermoor. One row per person in the core member file (`members`).

**Membership status.** The core system status code on the member record:

| Code | Meaning |
|---|---|
| `A` | Open — membership share is open and in good standing |
| `D` | Dormant — no member-initiated activity for 12 months or more |
| `R` | Restricted — membership open, access limited (fraud hold, legal order) |
| `C` | Closed — membership share closed |
| `W` | Charged off — membership closed with a loss to the credit union |

**Open membership.** Status `A`, `D` or `R`. This is the population that is
legally a member today. Use it for regulatory membership counts only.

**Active member.** A member with status `A` **and** at least one
member-initiated transaction, on an account where they are the primary owner, in
the last 90 days.

> Status `A` in the core system means the membership is *open*. It does **not**
> mean the member is active. About one in four open memberships has no
> member-initiated activity in the last quarter.

**Member-initiated transaction.** A transaction the member caused: card
purchase, ATM withdrawal, bill payment, transfer, deposit, and payroll direct
deposit. Identified by `initiated_by_cd = 'M'` on the transaction.

**System transaction.** A transaction Aldermoor or a third party posted:
dividends, interest, fees, and loan payments pulled from another institution.
Identified by `initiated_by_cd = 'S'`. System transactions never count as
member activity.

## 3. Rules

1. "Active members", "our active base" and "engaged membership" always mean the
   Active member definition above. Never substitute status `A`.
2. Activity is measured over a rolling 90 days ending on the reporting date.
3. A loan payment collected by ACH from another bank is a system transaction. A
   member whose only activity is such a payment is **not** active.
4. Activity on an account where the person is only the joint owner does not make
   them active.
5. Dormant, restricted, closed and charged-off members are never active.

## 4. Transaction type codes

| Code | Meaning | Initiated by |
|---|---|---|
| `DD` | Direct deposit (payroll or benefits by ACH) | Member |
| `POS` | Debit card purchase | Member |
| `BP` | Bill payment | Member |
| `ATM` | ATM withdrawal | Member |
| `XFR` | Transfer between accounts | Member |
| `DEP` | Branch or mobile deposit | Member |
| `DIV` | Dividend posted | System |
| `FEE` | Fee assessed | System |
| `LPE` | Loan payment pulled from an external institution | System |

## 5. Review

Reviewed annually by Member Experience and the Enterprise Data Office.
