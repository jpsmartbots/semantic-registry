#!/usr/bin/env python3
"""Load the two reconciliation feeds into a local DuckDB file.

    python seed.py [outfile]        (default ~/recon-demo.duckdb)

`registry serve --query --db <file>` attaches the file read-only as catalog
`workspace`, so the tables are workspace.recon.card_settlements and
workspace.recon.gl_entries. The data is synthetic: 60 card settlements and 59
ledger entries for January 2026, with twelve planted exceptions.
"""
import os
import sys

import duckdb

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.expanduser(sys.argv[1] if len(sys.argv) > 1 else "~/recon-demo.duckdb")
if os.path.exists(OUT):
    os.remove(OUT)
con = duckdb.connect(OUT)
cat = con.execute("SELECT current_database()").fetchone()[0]
con.execute(f'CREATE SCHEMA "{cat}".recon')
for table, file in (("card_settlements", "card_settlements_2026_01.csv"), ("gl_entries", "gl_entries_2026_01.csv")):
    con.execute(f'CREATE TABLE "{cat}".recon.{table} AS' f" SELECT * FROM read_csv_auto('{HERE}/data/{file}', header=true)")
counts = {t: con.execute(f'SELECT COUNT(*) FROM "{cat}".recon.{t}').fetchone()[0] for t in ("card_settlements", "gl_entries")}
con.close()
print(f"built {OUT}: card_settlements {counts['card_settlements']}, gl_entries {counts['gl_entries']}")
