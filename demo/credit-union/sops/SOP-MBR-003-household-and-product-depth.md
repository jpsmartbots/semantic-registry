# SOP-MBR-003 — Household and Product Depth Standard

| | |
|---|---|
| **Owner** | Marketing and Analytics (Director, Member Insights) |
| **Data steward** | Enterprise Data Office |
| **Effective** | 2026-02-01 |
| **Revision** | 3 |
| **Applies to** | Cross-sell reporting, campaign sizing, relationship pricing |

## 1. Purpose

"Products per member" has been quoted anywhere from 1.9 to 3.4 depending on who
ran the query. This standard defines household, product family and product depth
so the figure is reproducible.

## 2. Definitions

**Household.** Members who share a residence and are linked in the core system by
`household_id`. Campaigns are sized and mailed per household, not per member.

**Product family.** The grouping of products used for depth and cross-sell:

| Code | Family | Type |
|---|---|---|
| `SAV` | Savings | Deposit |
| `CHK` | Checking | Deposit |
| `MMA` | Money market | Deposit |
| `CD` | Certificates | Deposit |
| `CC` | Credit card | Loan |
| `AUT` | Auto loan | Loan |
| `PER` | Personal loan | Loan |
| `HEL` | Home equity | Loan |
| `MTG` | Mortgage | Loan |

**Membership share.** The Membership Share Savings account every member must
hold. It is a condition of membership, not a product choice.

**Product depth.** For a member, the number of **distinct product families** in
which they hold at least one **open** account as **primary owner**, **excluding
the membership share**.

**Deposit balance.** The 30-day average daily balance of a member's open deposit
accounts (`avg_daily_balance_30d`). Point-in-time balance (`current_balance`)
swings with pay cycles and is not used for profiling or tiering.

## 3. Rules

1. Count families, not accounts. Two checking accounts are one family.
2. Exclude the membership share. Including it inflates depth by exactly one for
   every member and hides single-service members.
3. Count primary ownership only. A joint owner is not credited with the product.
4. Closed and dormant accounts do not count.
5. Average product depth is reported for **active members** (SOP-MBR-001).
6. Households served is the number of distinct households with at least one
   active member.

## 4. Review

Reviewed annually by Member Insights.
