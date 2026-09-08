#!/usr/bin/env node
/**
 * Build the LOCAL demo database — no Databricks account needed.
 *
 * Converts demo/setup.sql (Databricks dialect, the single source of truth for
 * the demo data) into DuckDB dialect and writes a .duckdb file. `registry serve
 * --query --db <file>` attaches it read-only as catalog `workspace`, so the
 * governed bindings (`workspace.norvale_scm.inventory_lots`) resolve unchanged.
 *
 * Usage: node demo/seed-duckdb.mjs [outfile]     (default ~/norvale.duckdb)
 */
import { readFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(process.argv[2] ?? join(homedir(), "norvale.duckdb"));

/** Databricks SQL -> DuckDB SQL. Kept small and explicit on purpose. */
export function toDuckdb(sql) {
  let s = sql;
  // Metric Views are a Databricks-only feature — drop that block.
  s = s.replace(/CREATE OR REPLACE VIEW[\s\S]*?\$\$;/gi, "");
  // The file itself is the catalog; when attached it becomes `workspace`.
  s = s.replace(/workspace\.norvale_scm/g, "norvale_scm");
  // Comments: DuckDB has no inline column/table COMMENT clause.
  s = s.replace(/\s+COMMENT\s+'(?:[^']|'')*'/gi, "");
  // Date helpers.
  s = s.replace(/add_months\(\s*trunc\(\s*current_date\(\)\s*,\s*'MM'\s*\)\s*,\s*(-?\d+)\s*\)/gi,
    (_m, n) => `(date_trunc('month', CURRENT_DATE) + INTERVAL ${n} MONTH)`);
  s = s.replace(/trunc\(\s*current_date\(\)\s*,\s*'MM'\s*\)/gi, "date_trunc('month', CURRENT_DATE)");
  s = s.replace(/date_add\(\s*current_date\(\)\s*,\s*(-?\d+)\s*\)/gi, (_m, n) => `(CURRENT_DATE + ${n})`);
  s = s.replace(/current_date\(\)/gi, "CURRENT_DATE");
  // Types.
  s = s.replace(/\bSTRING\b/g, "VARCHAR");
  return s;
}

const statements = toDuckdb(readFileSync(join(here, "setup.sql"), "utf8"))
  .split(/;\s*\n/)
  .map((x) => x.replace(/^\s*--.*$/gm, "").trim())
  .filter(Boolean);

const { DuckDBInstance } = await import(
  join(here, "..", "packages", "serve", "node_modules", "@duckdb", "node-api", "lib", "duckdb.js")
).catch(() => import("@duckdb/node-api"));

mkdirSync(dirname(out), { recursive: true });
for (const f of [out, out + ".wal"]) if (existsSync(f)) rmSync(f);

const inst = await DuckDBInstance.create(out);
const conn = await inst.connect();
console.log(`Building ${out} (${statements.length} statements) …`);
for (const [i, stmt] of statements.entries()) {
  try {
    await conn.run(stmt);
  } catch (e) {
    console.error(`\nFAILED at statement ${i + 1}:\n${stmt.slice(0, 300)}\n-> ${e.message}`);
    process.exit(1);
  }
}

const one = async (q) => (await (await conn.runAndReadAll(q)).getRowsJson())[0][0];
console.log("\nVerifying the designed numbers:");
const checks = [
  ["naive on-hand PM-840 @ DAL (expect 8400)",
   "SELECT SUM(quantity_units) FROM norvale_scm.inventory_lots WHERE part_id='PT-840' AND dc_id='DC-DAL'"],
  ["governed shippable (expect 4900)",
   "SELECT SUM(quantity_units) FROM norvale_scm.inventory_lots WHERE part_id='PT-840' AND dc_id='DC-DAL' AND quality_status='released' AND date_code_expiry > CURRENT_DATE"],
  ["date-code restricted within 30 days (expect 900)",
   "SELECT SUM(quantity_units) FROM norvale_scm.inventory_lots WHERE part_id='PT-840' AND dc_id='DC-DAL' AND quality_status='released' AND date_code_expiry BETWEEN CURRENT_DATE AND CURRENT_DATE + 30"],
  ["open revenue exposure (expect 3700000)",
   "SELECT SUM(revenue_exposure_usd) FROM norvale_scm.supply_exceptions WHERE exception_status='open'"],
];
let bad = 0;
const want = ["8400", "4900", "900", "3700000"];
for (const [i, [label, q]] of checks.entries()) {
  const got = String(await one(q));
  const okk = got === want[i];
  if (!okk) bad++;
  console.log(`  ${okk ? "✓" : "✗"} ${label}: ${got}`);
}
console.log(bad ? `\n${bad} check(s) FAILED` : `\nDone. Local database: ${out}`);
process.exit(bad ? 1 : 0);
