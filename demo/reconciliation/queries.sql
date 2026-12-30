-- Queries to paste into the SQL workbench (./db.sh, http://localhost:4213).
-- Always use the full name: workspace.recon.<table>

-- 1. The two feeds
SELECT * FROM workspace.recon.card_settlements ORDER BY transaction_id LIMIT 10;
SELECT * FROM workspace.recon.gl_entries ORDER BY entry_id LIMIT 10;

-- 2. The schema: nothing declares how the two tables relate
SELECT table_name, column_name, data_type
FROM information_schema.columns
WHERE table_catalog = 'workspace' AND table_schema = 'recon'
ORDER BY table_name, ordinal_position;

-- 3. Row counts: 60 settlements, 59 ledger entries
SELECT 'card_settlements' AS source, COUNT(*) AS n, ROUND(SUM(amount), 2) AS total FROM workspace.recon.card_settlements
UNION ALL
SELECT 'gl_entries', COUNT(*), ROUND(SUM(amount), 2) FROM workspace.recon.gl_entries;

-- 4. What broke: the naive join says 52 matches for 51 settlements
SELECT COUNT(*) AS naive_matches
FROM workspace.recon.card_settlements s
JOIN workspace.recon.gl_entries g ON g.reference_id = s.invoice_number
WHERE ABS(s.amount - g.amount) <= 0.01
  AND strftime(s.transaction_date, '%Y-%m') = strftime(g.posting_date, '%Y-%m');

-- 5. Why: one invoice posted to the ledger twice, same day
SELECT * FROM workspace.recon.gl_entries
WHERE reference_id IN (SELECT reference_id FROM workspace.recon.gl_entries GROUP BY 1 HAVING COUNT(*) > 1)
ORDER BY entry_id;
