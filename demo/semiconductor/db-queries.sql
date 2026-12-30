-- Calder Ridge demo: queries for the database browser (./db.sh → http://localhost:4213)
-- Paste one block into a notebook cell and press Cmd+Enter.
-- The same queries are saved as views under memory > demo, so each one is also a single line.

-- 0. What is in the warehouse: 14 tables, row counts
SELECT table_name, estimated_size AS row_count FROM duckdb_tables() WHERE schema_name = 'scm' ORDER BY table_name;

-- 1. "Are we covered?" counting billed revenue only → 55%
--    Plausible: revenue is what has been invoiced. Wrong: it ignores orders that will ship this quarter.
WITH q AS (SELECT * FROM workspace.scm.fiscal_quarters WHERE CURRENT_DATE BETWEEN start_date AND end_date),
     plan AS (SELECT SUM(p.plan_amount) AS amount FROM workspace.scm.revenue_plan p JOIN q USING (fiscal_quarter_id) WHERE p.plan_version_cd = 'AOP'),
     billed AS (SELECT SUM(i.amount) AS amount FROM workspace.scm.invoices i JOIN q ON i.invoice_date BETWEEN q.start_date AND q.end_date)
SELECT round(billed.amount / 1e6) AS billed_musd, round(plan.amount / 1e6) AS plan_musd,
       round(100 * billed.amount / plan.amount) AS coverage_pct
FROM billed, plan;

-- 2. "Are we covered?" counting every open order → 102%
--    Plausible: the order book is bigger than the plan. Wrong: it counts orders committed for
--    later quarters, orders on credit hold, and orders supply cannot ship this quarter.
WITH q AS (SELECT * FROM workspace.scm.fiscal_quarters WHERE CURRENT_DATE BETWEEN start_date AND end_date),
     plan AS (SELECT SUM(p.plan_amount) AS amount FROM workspace.scm.revenue_plan p JOIN q USING (fiscal_quarter_id) WHERE p.plan_version_cd = 'AOP'),
     billed AS (SELECT SUM(i.amount) AS amount FROM workspace.scm.invoices i JOIN q ON i.invoice_date BETWEEN q.start_date AND q.end_date),
     open_orders AS (SELECT SUM(amount) AS amount FROM workspace.scm.order_lines WHERE line_status_cd = 'OPN')
SELECT round((billed.amount + open_orders.amount) / 1e6) AS billed_plus_open_musd, round(plan.amount / 1e6) AS plan_musd,
       round(100 * (billed.amount + open_orders.amount) / plan.amount) AS coverage_pct
FROM billed, plan, open_orders;

-- 3. The governed definition (metric.quarter_coverage, as it stands in the registry) → 90%
--    The statement itself is on the metric's page in the registry (./ui.sh), under Sources.
SELECT * FROM memory.demo.answer_3_governed_definition;

-- 4. All three answers in one result: same warehouse, same day, three different numbers
SELECT * FROM memory.demo.answers_side_by_side;

-- 5. The governed answer by end market, and the gap by reason (slide 2)
SELECT * FROM memory.demo.governed_by_end_market;
SELECT * FROM memory.demo.governed_gap_by_reason;

-- 6. Why the open order book overstates coverage: open orders by what will happen to them
SELECT CASE WHEN o.hold_cd = 'CRH' THEN 'On credit hold'
            WHEN o.committed_date <= q.end_date THEN 'Committed to ship this quarter'
            WHEN o.requested_date <= q.end_date THEN 'Wanted this quarter, committed later (' || COALESCE(o.delay_reason_cd, 'no reason') || ')'
            ELSE 'Requested for a later quarter' END AS open_orders,
       round(SUM(o.amount) / 1e6) AS musd
FROM workspace.scm.order_lines o, (SELECT * FROM workspace.scm.fiscal_quarters WHERE CURRENT_DATE BETWEEN start_date AND end_date) q
WHERE o.line_status_cd = 'OPN'
GROUP BY 1 ORDER BY 2 DESC;
