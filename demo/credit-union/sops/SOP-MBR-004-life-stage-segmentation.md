# SOP-MBR-004 — Life-Stage Segmentation Standard

| | |
|---|---|
| **Owner** | Marketing and Analytics (Director, Member Insights) |
| **Data steward** | Enterprise Data Office |
| **Effective** | 2026-03-01 |
| **Revision** | 1 |
| **Applies to** | Member profiling, campaign targeting, product design |

## 1. Purpose

Aldermoor profiles members by life stage rather than by generation label, because
needs follow age and circumstance, not birth cohort names.

## 2. Life-stage segments

The segment is stored on the member record as `life_stage_cd`, recalculated by
the core batch on the first of each month from the member's age.

| Code | Segment | Age | Also called |
|---|---|---|---|
| `SO` | Starting Out | 18–29 | young adults, early career |
| `BL` | Building | 30–44 | young families, builders |
| `ES` | Established | 45–59 | peak earners, mid-life |
| `RT` | Retirement | 60 and over | retirees, seniors, pre-retirees |

## 3. Rules

1. Always use the stored segment code. Do not recompute segments from birth date
   in ad hoc queries: boundary handling differs and the results will not match.
2. Generation names (Gen Z, Millennial, Gen X, Boomer) are not Aldermoor
   segments and must not appear in board or regulatory reporting.
3. Segment profiles are reported for active members unless stated otherwise.

## 4. Review

Age bands are reviewed every two years.
