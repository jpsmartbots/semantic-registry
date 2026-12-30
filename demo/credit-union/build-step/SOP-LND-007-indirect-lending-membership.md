# SOP-LND-007 — Indirect Lending Membership Standard

| | |
|---|---|
| **Owner** | Consumer Lending (VP, Lending) |
| **Data steward** | Enterprise Data Office |
| **Effective** | 2026-11-01 |
| **Revision** | 1 |
| **Applies to** | Member profiling, growth reporting, dealer program reviews |

## 1. Purpose

Roughly one member in nine joined Aldermoor because a car dealer arranged their
auto loan with us. These members were never asked to choose Aldermoor, and most
hold nothing but the loan. Counting them like any other member overstates the
strength of the membership base. This standard defines the group and how it is
reported.

## 2. Definitions

**Dealer.** An auto dealership that has signed Aldermoor's indirect lending
agreement and originates auto loans on our behalf (`dealers`).

**Acquisition channel.** How the member first joined, stored on the member
record as `acq_channel_cd`:

| Code | Channel | Also called |
|---|---|---|
| `BR` | Branch | walk-in, in person |
| `ON` | Online | digital, web application |
| `IN` | Indirect | dealer, indirect lending |
| `SG` | Select employer group | SEG, employer, workplace |
| `RF` | Member referral | referral, refer-a-friend |

**Indirect member.** A member whose acquisition channel is `IN`. The dealer that
originated the relationship is recorded as `orig_dealer_id`.

**Indirect-only member.** An indirect member with open membership (status `A`)
whose product depth (SOP-MBR-003) is exactly 1 — the dealer-originated auto loan
— and who holds no loan originated directly with Aldermoor.

**Converted indirect member.** An indirect member who has become a primary
relationship member (SOP-MBR-002).

**Indirect conversion rate.** Converted indirect members divided by indirect
members with status `A`.

## 3. Rules

1. Indirect members are members and are included in regulatory membership
   counts.
2. An indirect-only member is not an active member unless they meet the activity
   test in SOP-MBR-001. Loan payments pulled from another bank do not count.
3. Engagement and growth reporting must show indirect members separately from
   members acquired through other channels.
4. Dealer program reviews report indirect conversion rate by originating dealer.
5. A loan is indirect when `orig_channel_cd = 'I'` on the loan record; `'D'`
   means it was originated directly by Aldermoor.

## 4. Review

Reviewed annually by Consumer Lending and Member Insights.
