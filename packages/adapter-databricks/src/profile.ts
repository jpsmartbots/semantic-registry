import type { DatabricksClient } from "./client.js";

export type ColumnRole = "key" | "dimension" | "measure" | "attribute";

export interface ColumnProfile {
  name: string;
  dataType: string;
  comment?: string;
  nullable: boolean;
  distinctApprox: number;
  nullFraction: number;
  role: ColumnRole;
  values?: { value: string; count: number }[];
  numeric?: { min: string; max: string; avg: string };
}

export interface TableProfile {
  name: string;
  comment?: string;
  rowsApprox: number;
  columns: ColumnProfile[];
}

export interface ProfileReport {
  source: string;
  profiledAt: string;
  options: { maxDistinct: number; topN: number; all: boolean };
  tables: TableProfile[];
}

export interface ProfileOptions {
  maxDistinct?: number;
  topN?: number;
  all?: boolean;
}

const NUMERIC_TYPES = /^(tinyint|smallint|int|integer|bigint|float|double|decimal|numeric|real)/i;
const TEXT_TYPES = /^(string|char|varchar|binary)/i;

export function isNumericType(dataType: string): boolean {
  return NUMERIC_TYPES.test(dataType.trim());
}
function isProfilableType(dataType: string): boolean {
  return isNumericType(dataType) || TEXT_TYPES.test(dataType.trim()) || /^(boolean|date|timestamp)/i.test(dataType.trim());
}

function bt(name: string): string {
  return "`" + name.replace(/`/g, "") + "`";
}

/** Classify a column's role from its cardinality + type. */
export function classifyRole(
  col: { dataType: string; distinctApprox: number },
  rowsApprox: number,
  maxDistinct: number,
): ColumnRole {
  const nearUnique = rowsApprox > 0 && col.distinctApprox >= rowsApprox * 0.95;
  if (nearUnique) return "key";
  if (col.distinctApprox > 0 && col.distinctApprox <= maxDistinct) return "dimension";
  if (isNumericType(col.dataType)) return "measure";
  return "attribute";
}

/**
 * One aggregate query: row count + per-column distinct/null (+ numeric stats) and,
 * in the same single pass, the top-K values via `approx_top_k`. The latter is a
 * bounded-memory space-saving sketch, so it is safe even on high-cardinality
 * columns (we only keep the result for the ones that classify as dimensions).
 * This collapses what used to be one GROUP BY per dimension column into zero extra
 * round-trips — one query per table regardless of width.
 */
export function statsQuery(
  fqTable: string,
  columns: { name: string; dataType: string }[],
  topN = 25,
): string {
  const parts = ["COUNT(*) AS `__rows`"];
  for (const c of columns) {
    if (!isProfilableType(c.dataType)) continue;
    parts.push(`APPROX_COUNT_DISTINCT(${bt(c.name)}) AS ${bt(c.name + "__dc")}`);
    parts.push(`COUNT(${bt(c.name)}) AS ${bt(c.name + "__nn")}`);
    if (isNumericType(c.dataType)) {
      parts.push(`CAST(MIN(${bt(c.name)}) AS STRING) AS ${bt(c.name + "__min")}`);
      parts.push(`CAST(MAX(${bt(c.name)}) AS STRING) AS ${bt(c.name + "__max")}`);
      parts.push(`CAST(AVG(${bt(c.name)}) AS STRING) AS ${bt(c.name + "__avg")}`);
    }
    parts.push(`to_json(approx_top_k(${bt(c.name)}, ${topN})) AS ${bt(c.name + "__tk")}`);
  }
  return `SELECT ${parts.join(", ")} FROM ${fqTable}`;
}

/**
 * Parse a `to_json(approx_top_k(...))` blob into value/count pairs. `approx_top_k`
 * returns `array<struct<item, count>>`; JSON key names can vary by runtime, so fall
 * back to positional fields (first = value, second = count) and drop null items.
 */
export function parseTopK(json: string | undefined): { value: string; count: number }[] {
  if (!json) return [];
  let arr: unknown;
  try {
    arr = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(arr)) return [];
  return arr.flatMap((el) => {
    let item: unknown;
    let count: unknown;
    if (el && typeof el === "object") {
      const rec = el as Record<string, unknown>;
      item = "item" in rec ? rec.item : Object.values(rec)[0];
      count = "count" in rec ? rec.count : Object.values(rec)[1];
    } else {
      item = el;
      count = 0;
    }
    if (item == null) return [];
    return [{ value: String(item), count: Number(count ?? 0) }];
  });
}

function rowsToRecords(cols: string[], rows: unknown[][]): Record<string, string>[] {
  return rows.map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i] == null ? "" : String(r[i])])));
}

/**
 * Profile a Databricks scope (catalog.schema[.table]) into a structured report:
 * tables + columns, comments, cardinality/null profiling, role classification, and
 * — for low-cardinality dimensions (or all columns when `opts.all`) — the top-N
 * distinct values (the controlled vocabulary). Deterministic; no LLM. All
 * workspace-specific SQL lives here for probe-and-fix.
 */
export async function profileScope(
  client: DatabricksClient,
  scope: { catalog: string; schema: string; table?: string },
  opts: ProfileOptions = {},
): Promise<ProfileReport> {
  const maxDistinct = opts.maxDistinct ?? 100;
  const topN = opts.topN ?? 25;
  const all = opts.all ?? false;
  const { catalog, schema } = scope;
  const ctx = { catalog, schema };

  const tableFilter = scope.table ? ` AND table_name = '${scope.table}'` : "";
  const tablesRes = await client.execute(
    `SELECT table_name, comment FROM ${bt(catalog)}.information_schema.tables WHERE table_schema = '${schema}' AND table_type IN ('MANAGED','EXTERNAL','TABLE','BASE TABLE')${tableFilter} ORDER BY table_name`,
    ctx,
  );
  const tableRows = rowsToRecords(tablesRes.columns, tablesRes.rows);

  const tables: TableProfile[] = [];
  for (const t of tableRows) {
    const tableName = t.table_name!;
    const fq = `${bt(catalog)}.${bt(schema)}.${bt(tableName)}`;

    const colsRes = await client.execute(
      `SELECT column_name, full_data_type, comment, is_nullable FROM ${bt(catalog)}.information_schema.columns WHERE table_schema = '${schema}' AND table_name = '${tableName}' ORDER BY ordinal_position`,
      ctx,
    );
    const colRows = rowsToRecords(colsRes.columns, colsRes.rows);
    const cols = colRows.map((c) => ({
      name: c.column_name!,
      dataType: c.full_data_type || c.data_type || "string",
      comment: c.comment || undefined,
      nullable: (c.is_nullable ?? "YES").toUpperCase() !== "NO",
    }));

    const stats = await client.execute(statsQuery(fq, cols, topN), ctx);
    const s = rowsToRecords(stats.columns, stats.rows)[0] ?? {};
    const rowsApprox = Number(s.__rows ?? 0);

    const columns: ColumnProfile[] = [];
    for (const c of cols) {
      const dc = Number(s[c.name + "__dc"] ?? 0);
      const nn = Number(s[c.name + "__nn"] ?? 0);
      const nullFraction = rowsApprox > 0 ? Math.round((1 - nn / rowsApprox) * 1000) / 1000 : 0;
      const role = classifyRole({ dataType: c.dataType, distinctApprox: dc }, rowsApprox, maxDistinct);
      const col: ColumnProfile = {
        name: c.name,
        dataType: c.dataType,
        comment: c.comment,
        nullable: c.nullable,
        distinctApprox: dc,
        nullFraction,
        role,
      };
      if (isNumericType(c.dataType) && s[c.name + "__min"] !== undefined) {
        col.numeric = { min: s[c.name + "__min"]!, max: s[c.name + "__max"]!, avg: s[c.name + "__avg"]! };
      }
      const wantValues = all || role === "dimension";
      if (wantValues && dc > 0) {
        const parsed = parseTopK(s[c.name + "__tk"]).slice(0, topN);
        if (parsed.length) col.values = parsed;
      }
      columns.push(col);
    }
    tables.push({ name: tableName, comment: t.comment || undefined, rowsApprox, columns });
  }

  return {
    source: `${catalog}.${schema}`,
    profiledAt: new Date().toISOString(),
    options: { maxDistinct, topN, all },
    tables,
  };
}
