import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabricksClient } from "@smartbots/adapter-databricks";
import type { QueryResult } from "@smartbots/adapter-databricks";
import { loadRegistry } from "@smartbots/registry-core";

/**
 * OPTIONAL execution leg — only mounted when `registry serve` is started with
 * `--query`. Keeps the context plane (deterministic meaning) separable from
 * database actions: without the flag, the server cannot touch the warehouse.
 * Read-only by construction: single SELECT/WITH statements only, row-capped,
 * every execution audit-logged with the meaning it was derived from.
 */

export const DEFAULT_ROW_LIMIT = 100;
export const MAX_ROW_LIMIT = 1000;

const FORBIDDEN =
  /\b(insert|update|delete|merge|drop|create|alter|truncate|grant|revoke|replace|copy|vacuum|optimize|refresh|set|use|call|analyze|msck)\b/i;

export interface SqlValidation {
  ok: boolean;
  reason?: string;
  /** The statement that will actually run (row cap applied). */
  sql?: string;
}

/** Enforce read-only shape and apply the row cap. */
export function validateSql(raw: string, limit = DEFAULT_ROW_LIMIT): SqlValidation {
  const sql = raw.trim().replace(/;+\s*$/, "");
  if (!sql) return { ok: false, reason: "empty statement" };
  if (sql.includes(";")) return { ok: false, reason: "multiple statements are not allowed" };
  if (!/^\s*(select|with)\b/i.test(sql)) {
    return { ok: false, reason: "only SELECT (or WITH ... SELECT) statements are allowed" };
  }
  if (FORBIDDEN.test(sql)) {
    return { ok: false, reason: "statement contains a write/DDL keyword — this endpoint is read-only" };
  }
  const capped = Math.max(1, Math.min(limit, MAX_ROW_LIMIT));
  const hasLimit = /\blimit\s+\d+\b/i.test(sql);
  return { ok: true, sql: hasLimit ? sql : `SELECT * FROM (\n${sql}\n) AS __q LIMIT ${capped}` };
}

export interface QueryRunnerOptions {
  root: string;
  /** Path to a local DuckDB file — when set, queries run fully locally (the file
   * is attached read-only as catalog `workspace`, so warehouse-style FQNs like
   * `workspace.veg_mgmt.threats` resolve unchanged). When unset, Databricks. */
  db?: string;
  /** Injectable for tests. */
  client?: Pick<DatabricksClient, "execute">;
  /** Version of the registry snapshot serving this call; recorded in the audit log. */
  registryVersion?: string;
}

export interface RunQueryInput {
  sql: string;
  /** Registry object id(s) the SQL was derived from — the meaning audit trail. */
  derived_from?: string[];
  limit?: number;
}

export interface RunQueryOutput {
  ok: boolean;
  error?: string;
  sql?: string;
  columns?: string[];
  rows?: string[][];
  row_count?: number;
  truncated_at?: number;
}

/** Build a Databricks client from adapters.config.yaml options + environment. */
function clientFromConfig(root: string): Pick<DatabricksClient, "execute"> {
  const loaded = loadRegistry(root);
  const opts = (loaded.adapters.adapters.databricks?.options ?? {}) as Record<string, unknown>;
  const host = process.env.DATABRICKS_HOST || (opts.host as string | undefined);
  const warehouseId = process.env.DATABRICKS_WAREHOUSE_ID || (opts.warehouse_id as string | undefined);
  const token = process.env.DATABRICKS_TOKEN;
  if (!host || !warehouseId) {
    throw new Error("Databricks host/warehouse not configured (run `registry connect databricks`).");
  }
  if (!token) throw new Error("DATABRICKS_TOKEN is not set in the server's environment.");
  return new DatabricksClient({ host, warehouseId, token });
}

// One cached read-only DuckDB connection per db file.
const duckConns = new Map<string, Promise<{ runAndReadAll(sql: string): Promise<{ columnNames(): string[]; getRowsJson(): unknown[][] }> }>>();

function duckdbClient(dbPath: string): Pick<DatabricksClient, "execute"> {
  if (!duckConns.has(dbPath)) {
    duckConns.set(
      dbPath,
      (async () => {
        const { DuckDBInstance } = await import("@duckdb/node-api");
        const inst = await DuckDBInstance.create(":memory:");
        const conn = await inst.connect();
        await conn.runAndReadAll(`ATTACH '${dbPath.replace(/'/g, "''")}' AS workspace (READ_ONLY)`);
        return conn;
      })(),
    );
  }
  return {
    async execute(sql: string) {
      const conn = await duckConns.get(dbPath)!;
      const r = await conn.runAndReadAll(sql);
      return {
        columns: r.columnNames(),
        rows: r.getRowsJson().map((row) => row.map((c) => (c === null || c === undefined ? "" : String(c)))),
      };
    },
  };
}

export async function runQuery(opts: QueryRunnerOptions, input: RunQueryInput): Promise<RunQueryOutput> {
  const limit = input.limit ?? DEFAULT_ROW_LIMIT;
  const v = validateSql(input.sql, limit);
  if (!v.ok) return { ok: false, error: v.reason };

  let client: Pick<DatabricksClient, "execute">;
  try {
    client = opts.client ?? (opts.db ? duckdbClient(opts.db) : clientFromConfig(opts.root));
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }

  let result: QueryResult;
  try {
    result = await client.execute(v.sql!);
  } catch (e) {
    audit(opts.root, { registry_version: opts.registryVersion, sql: v.sql, derived_from: input.derived_from, error: (e as Error).message });
    return { ok: false, error: (e as Error).message, sql: v.sql };
  }

  audit(opts.root, { registry_version: opts.registryVersion, sql: v.sql, derived_from: input.derived_from, rows: result.rows.length });
  return {
    ok: true,
    sql: v.sql,
    columns: result.columns,
    rows: result.rows,
    row_count: result.rows.length,
    truncated_at: Math.max(1, Math.min(limit, MAX_ROW_LIMIT)),
  };
}

/** Every execution is logged: which meaning produced which SQL produced how many rows. */
function audit(root: string, entry: Record<string, unknown>): void {
  try {
    const file = join(root, ".smartbots", "serve-query-log.jsonl");
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, JSON.stringify({ ts: new Date().toISOString(), ...entry }) + "\n");
  } catch {
    /* auditing must never break serving */
  }
}
