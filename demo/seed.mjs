#!/usr/bin/env node
/**
 * Seed the demo schema (workspace.supply_chain_demo) into Databricks by running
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

console.log(`Seeding ${statements.length} statements into workspace.supply_chain_demo …`);
for (const [i, stmt] of statements.entries()) {
  const label = stmt.split(/\s+/).slice(0, 4).join(" ");
  process.stdout.write(`  [${i + 1}/${statements.length}] ${label} … `);
  await client.execute(stmt);
  console.log("ok");
}

console.log("\nVerifying the playbook's designed numbers:");
const checks = [
  [
    "naive on-hand for NC-500-10 @ DAL (expect 8400)",
    `SELECT SUM(quantity_units) FROM workspace.supply_chain_demo.inventory_lots
     WHERE sku_id='S-500-10' AND dc_id='DC-DAL'`,
  ],
  [
    "governed available (released & unexpired) (expect 4900)",
    `SELECT SUM(quantity_units) FROM workspace.supply_chain_demo.inventory_lots
     WHERE sku_id='S-500-10' AND dc_id='DC-DAL'
       AND quality_status='released' AND expiry_date > current_date()`,
  ],
  [
    "short-dated within 30 days (expect 900)",
    `SELECT SUM(quantity_units) FROM workspace.supply_chain_demo.inventory_lots
     WHERE sku_id='S-500-10' AND dc_id='DC-DAL' AND quality_status='released'
       AND expiry_date BETWEEN current_date() AND date_add(current_date(), 30)`,
  ],
  [
    "open revenue exposure total (expect 3700000)",
    `SELECT SUM(revenue_exposure_usd) FROM workspace.supply_chain_demo.supply_exceptions
     WHERE exception_status='open'`,
  ],
];
for (const [label, q] of checks) {
  const r = await client.execute(q);
  console.log(`  ${label}: ${r.rows[0]?.[0]}`);
}
console.log("\nDone. Schema: workspace.supply_chain_demo");
