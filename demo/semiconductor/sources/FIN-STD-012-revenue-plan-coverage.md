# FIN-STD-012 Revenue Plan Coverage Standard

Calder Ridge Semiconductor · Finance operations · rev 1.2 · effective 2 November 2026
Owner: Finance operations. Reviewed by: Supply chain planning, Sales operations.

## 1. Purpose

Leadership asks one question every week: are we covered for the quarter's plan? This
standard fixes what "covered" means so that every report, and every answer, gives the
same number.

## 2. Definition

**Quarter coverage** is the share of the approved revenue plan that is already billed or
in backlog due this quarter.

    quarter coverage = (billed revenue + backlog due this quarter) / approved plan

- **Billed revenue** is invoiced amounts in the current fiscal quarter to date.
- **Backlog due this quarter** is open order lines whose committed ship date is on or
  before the last day of the quarter. Backlog counts only when the committed ship date
  falls inside the quarter.
- **Approved plan** is the approved operating plan (see FIN-STD-004).

## 3. What is excluded

- Orders due in a later quarter, even if the customer first asked for them this quarter.
- Cancelled orders.
- Orders on credit hold, until the hold is released.

Quarter coverage is not on-time delivery. On-time delivery is counted in order lines
shipped; coverage is counted in dollars against plan.

## 4. The gap and its reasons

The **plan gap** is the part of the approved plan that is neither billed nor in backlog
due this quarter. Each dollar of the gap is given exactly one reason:

| Reason | Meaning |
|---|---|
| Waiting on wafers | The customer wants it this quarter; supply has committed it later because wafers are short. |
| Lost to test yield | As above, because final test yield reduced the units available. |
| On credit hold | The order is due this quarter but is on credit hold. |
| Not yet booked | Plan with no order against it. |

Credit hold takes precedence over a supply reason. What is left after all open order
lines is "not yet booked", so the reasons always add up to the gap.

## 5. Reporting

Coverage is reported for the company, by end market and by product family. In the daily
summary an end market below 80% is flagged High. Between 80% and 90% it is flagged Watch
from the eighth week of the quarter.

## Revision history

| Rev | Date | Change |
|---|---|---|
| 1.0 | February 2026 | First issue. Coverage counted all open orders. |
| 1.1 | May 2026 | Backlog limited to committed ship dates inside the quarter. |
| 1.2 | November 2026 | Orders on credit hold excluded. Gap reasons added. |
