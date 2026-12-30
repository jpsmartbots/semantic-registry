import type { Server } from "node:http";
import { createServeApp, createHolder } from "./rest.js";
import { startMcpStdio } from "./mcp.js";
import { watchRegistry } from "./watch.js";

export { buildSnapshot, normalize } from "./snapshot.js";
export type { ServeSnapshot, RelEdge } from "./snapshot.js";
export * as tools from "./tools.js";
export { createServeApp, createHolder } from "./rest.js";
export type { SnapshotHolder } from "./rest.js";
export { buildMcpServer, startMcpStdio } from "./mcp.js";
export { watchRegistry } from "./watch.js";
export type { WatchHandle } from "./watch.js";
export { ContextClient, ContextServerError } from "./client.js";
export type { ContextClientOptions, Envelope } from "./client.js";
export { runQuery, validateSql, DEFAULT_ROW_LIMIT, MAX_ROW_LIMIT } from "./query.js";
export type { RunQueryInput, RunQueryOutput } from "./query.js";

export interface ServeOptions {
  root: string;
  port?: number;
  /** Interface to bind. Default 127.0.0.1 (this machine only); use 0.0.0.0 to
   * expose on the network — pair it with `token`. */
  host?: string;
  /** Require `Authorization: Bearer <token>` on REST calls. */
  token?: string;
  /** Reload the snapshot when registry files change (default true). */
  watch?: boolean;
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
  watching: boolean;
}

/** Start the semantic serving plane over the registry at `root`. */
export async function startServe(opts: ServeOptions): Promise<StartedServe> {
  if (opts.mcp) {
    const holder = createHolder(opts.root);
    await startMcpStdio(holder, { query: opts.query, db: opts.db });
    if (opts.watch !== false) watchRegistry(holder);
    return {
      mode: "mcp-stdio",
      watching: opts.watch !== false,
      objects: holder.current.objects.length,
      fingerprint: holder.current.fingerprint,
    };
  }
  const port = opts.port ?? 7000;
  const host = opts.host ?? "127.0.0.1";
  const { app, holder } = createServeApp(opts.root, { query: opts.query, db: opts.db, token: opts.token });
  const server = await new Promise<Server>((resolve, reject) => {
    const s = app.listen(port, host, () => resolve(s));
    s.on("error", reject);
  });
  const watcher = opts.watch !== false ? watchRegistry(holder) : undefined;
  if (watcher) server.on("close", () => watcher.close());
  const shownHost = host === "0.0.0.0" || host === "::" ? "localhost" : host;
  return {
    mode: "http",
    url: `http://${shownHost.includes(":") ? `[${shownHost}]` : shownHost}:${port}`,
    server,
    watching: !!watcher,
    objects: holder.current.objects.length,
    fingerprint: holder.current.fingerprint,
  };
}
