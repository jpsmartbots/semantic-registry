# FIN-CR-031 Change request: backlog on quality hold

Calder Ridge Semiconductor · Finance operations · raised by the VP Operations
Status: approved for drafting. Changes FIN-STD-012 rev 1.2.

## Problem

When quality engineering puts a part on hold, the committed ship dates of its open
orders are not changed until the hold is resolved. Those orders still count as backlog
due this quarter, so coverage is overstated while the part cannot ship.

## Change

Backlog for a part under an open quality hold is not covered until the hold is released.

- Quarter coverage: do not count backlog due this quarter for a part that has an open
  quality hold (a hold with no release date).
- Plan gap: report that backlog in the gap with a new reason, "on quality hold".
- Credit hold still takes precedence when an order line has both.
- Nothing else in FIN-STD-012 changes.

## Effect

Finance operations expects coverage to fall by about two points this week. The daily
summary and every chat answer must show the same figure from the day this is approved.
