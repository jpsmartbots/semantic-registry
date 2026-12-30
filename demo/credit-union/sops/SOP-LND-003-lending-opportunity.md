# SOP-LND-003 — Lending Opportunity Standard

| | |
|---|---|
| **Owner** | Consumer Lending (VP, Lending) |
| **Data steward** | Enterprise Data Office |
| **Effective** | 2026-09-01 |
| **Revision** | 2 |
| **Applies to** | Loan campaigns, branch outreach lists, lending pipeline reviews |

## 1. Purpose

Loan campaigns used to go to every member with a checking account. Response was
poor and members with a loan already were mailed again. This standard defines
which households are worth a lending conversation, so that outreach lists are
the same whoever builds them.

This is a targeting rule. It is not a credit decision and not a statistical
propensity score.

## 2. Definitions

**Household deposits.** The 30-day average daily balance of all open deposit
accounts held by the members of a household (SOP-MBR-003).

**Lending-ready household.** A household that meets all four tests:

1. At least one member is a primary relationship member (SOP-MBR-002): the
   household's income already arrives here.
2. No member of the household holds an open auto loan, personal loan, home
   equity line or first mortgage with Aldermoor (product families `AUT`, `PER`,
   `HEL`, `MTG`). A credit card does not disqualify the household.
3. No member of the household has status `R` (restricted) or `W` (charged off).
4. Household deposits are $5,000 or more.

**Lending opportunity tier.** Lending-ready households ranked by household
deposits:

| Tier | Name | Household deposits |
|---|---|---|
| `1` | Priority | $25,000 or more |
| `2` | Standard | $10,000 to $24,999 |
| `3` | Nurture | $5,000 to $9,999 |

## 3. Rules

1. Lending outreach is made per household, never per member: one conversation,
   addressed to the household.
2. Outreach lists are ordered by household deposits, highest first, and report
   the tier.
3. Being lending-ready is not approval. Every application goes through
   underwriting.
4. Lists are rebuilt on the day they are used. Readiness changes as direct
   deposits start and stop.

## 4. Review

Reviewed twice a year by Consumer Lending and Member Insights.
