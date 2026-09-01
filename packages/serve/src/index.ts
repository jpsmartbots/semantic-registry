import type { Server } from "node:http";
import { createServeApp, createHolder } from "./rest.js";
import { startMcpStdio } from "./mcp.js";

export { buildSnapshot, normalize } from "./snapshot.js";
export type { ServeSnapshot, RelEdge } from "./snapshot.js";
export * as tools from "./tools.js";
export { createServeApp, createHolder } from "./rest.js";
export type { SnapshotHolder } from "./rest.js";
export { buildMcpServer, startMcpStdio } from "./mcp.js";
export { runQuery, validateSql, DEFAULT_ROW_LIMIT, MAX_ROW_LIMIT } from "./query.js";
export type { RunQueryInput, RunQueryOutput } from "./query.js";

export interface ServeOptions {
  root: string;
  port?: number;
  /** Run as an MCP stdio server instead of HTTP (for `claude mcp add ... -- registry serve --mcp`). */
  mcp?: boolean;
  /** Mount the optional read-only SQL execution tool. Off by default so the
   * context plane stays separable from database actions. */
  query?: boolean;
  /** Local DuckDB file for the query tool (offline engine); default Databricks. */
  db?: string;
}

export interface StartedServe {
  url?: string;
  server?: Server;
  mode: "http" | "mcp-stdio";
  objects: number;
  fingerprint: string;
}

/** Start the semantic serving plane over the registry at `root`. */
export async function startServe(opts: ServeOptions): Promise<StartedServe> {
  if (opts.mcp) {
    const holder = createHolder(opts.root);
    await startMcpStdio(holder, { query: opts.query, db: opts.db });
    return {
      mode: "mcp-stdio",
      objects: holder.current.objects.length,
      fingerprint: holder.current.fingerprint,
    };
  }
  const port = opts.port ?? 7000;
  const { app, holder } = createServeApp(opts.root, { query: opts.query, db: opts.db });
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(port, () => resolve(s));
  });
  return {
    mode: "http",
    url: `http://localhost:${port}`,
    server,
    objects: holder.current.objects.length,
    fingerprint: holder.current.fingerprint,
  };
}
