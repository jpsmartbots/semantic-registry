#!/usr/bin/env node
/**
 * Seed the demo schema (workspace.norvale_scm) into Databricks by running
 * demo/setup.sql statement-by-statement, then verify the playbook's designed
 * numbers. Idempotent — rerun any time to reset the data.
 *
 * Env: DATABRICKS_HOST, DATABRICKS_WAREHOUSE_ID, DATABRICKS_TOKEN
 * Usage: node demo/seed.mjs
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const { DatabricksClient } = await import(
  join(here, "..", "packages", "adapter-databricks", "dist", "index.js")
);

const host = process.env.DATABRICKS_HOST;
const warehouseId = process.env.DATABRICKS_WAREHOUSE_ID;
const token = process.env.DATABRICKS_TOKEN;
if (!host || !warehouseId || !token) {
  console.error("Set DATABRICKS_HOST, DATABRICKS_WAREHOUSE_ID, DATABRICKS_TOKEN");
  process.exit(1);
}
const client = new DatabricksClient({ host, warehouseId, token });

const sql = readFileSync(join(here, "setup.sql"), "utf8");
const statements = sql
  .split(/;\s*\n/)
  .map((s) => s.replace(/^--.*$/gm, "").trim())
  .filter(Boolean);

console.log(`Seeding ${statements.length} statements into workspace.norvale_scm …`);
for (const [i, stmt] of statements.entries()) {
  const label = stmt.split(/\s+/).slice(0, 4).join(" ");
  process.stdout.write(`  [${i + 1}/${statements.length}] ${label} … `);
  await client.execute(stmt);
  console.log("ok");
}

console.log("\nVerifying the playbook's designed numbers:");
const checks = [
  [
    "naive on-hand for PM-840 @ DAL (expect 8400)",
    `SELECT SUM(quantity_units) FROM workspace.norvale_scm.inventory_lots
     WHERE part_id='PT-840' AND dc_id='DC-DAL'`,
  ],
  [
    "governed shippable (released & date-code valid) (expect 4900)",
    `SELECT SUM(quantity_units) FROM workspace.norvale_scm.inventory_lots
     WHERE part_id='PT-840' AND dc_id='DC-DAL'
       AND quality_status='released' AND date_code_expiry > current_date()`,
  ],
  [
    "date-code restricted within 30 days (expect 900)",
    `SELECT SUM(quantity_units) FROM workspace.norvale_scm.inventory_lots
     WHERE part_id='PT-840' AND dc_id='DC-DAL' AND quality_status='released'
       AND date_code_expiry BETWEEN current_date() AND date_add(current_date(), 30)`,
  ],
  [
    "open revenue exposure total (expect 3700000)",
    `SELECT SUM(revenue_exposure_usd) FROM workspace.norvale_scm.supply_exceptions
     WHERE exception_status='open'`,
  ],
];
for (const [label, q] of checks) {
  const r = await client.execute(q);
  console.log(`  ${label}: ${r.rows[0]?.[0]}`);
}
console.log("\nDone. Schema: workspace.norvale_scm");
