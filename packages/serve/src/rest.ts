import express from "express";
import type { Express, Request } from "express";
import { buildSnapshot } from "./snapshot.js";
import type { ServeSnapshot } from "./snapshot.js";
import * as tools from "./tools.js";
import { runQuery } from "./query.js";

export interface ServeAppOptions {
  /** Mount the optional read-only SQL execution tool (`--query`). Off by default
   * so the context plane stays separable from database actions. */
  query?: boolean;
  /** Local DuckDB file for the query tool (offline engine); default Databricks. */
  db?: string;
}

/** Mutable holder so /reload can hot-swap the snapshot without restarting. */
export interface SnapshotHolder {
  current: ServeSnapshot;
  reload(): ServeSnapshot;
}

export function createHolder(root: string): SnapshotHolder {
  const holder: SnapshotHolder = {
    current: buildSnapshot(root),
    reload() {
      holder.current = buildSnapshot(root);
      return holder.current;
    },
  };
  return holder;
}

function scopeOf(req: Request): tools.ScopeOpts {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const agent = (body.agent_id as string) ?? (req.query.agent_id as string);
  const domains = (body.domains as string[]) ?? (typeof req.query.domains === "string" ? (req.query.domains as string).split(",") : undefined);
  return { agent_id: agent, domains };
}

/**
 * REST transport for agents/frameworks that do not speak MCP. Same handlers,
 * same envelope: POST /api/tools/<name> with a JSON body of the tool's params.
 */
export function createServeApp(root: string, opts: ServeAppOptions = {}): { app: Express; holder: SnapshotHolder } {
  const holder = createHolder(root);
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  app.get("/healthz", (_req, res) => {
    res.json({ ok: true, registry_version: holder.current.fingerprint });
  });

  app.get("/api/manifest", (_req, res) => {
    const snap = holder.current;
    res.json(tools.envelope(snap, snap.domains, tools.manifest(snap)));
  });

  app.post("/api/reload", (_req, res) => {
    const snap = holder.reload();
    res.json({ ok: true, registry_version: snap.fingerprint, loaded_at: snap.loadedAt });
  });

  app.post("/api/tools/:name", (req, res) => {
    const snap = holder.current;
    const scope = scopeOf(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const resolvedScope = tools.resolveScope(snap, scope);
    try {
      switch (req.params.name) {
        case "manifest":
          return res.json(tools.envelope(snap, resolvedScope, tools.manifest(snap)));
        case "bootstrap":
          return res.json(tools.envelope(snap, resolvedScope, tools.bootstrap(snap, { ...scope, hot_terms: body.hot_terms as number })));
        case "define":
          if (!body.term) return res.status(400).json({ error: "term is required" });
          return res.json(tools.envelope(snap, resolvedScope, tools.define(snap, { ...scope, term: String(body.term) })));
        case "resolve_value":
          if (!body.field || body.value === undefined) return res.status(400).json({ error: "field and value are required" });
          return res.json(tools.envelope(snap, resolvedScope, tools.resolveValue(snap, { ...scope, field: String(body.field), value: String(body.value) })));
        case "neighborhood":
          if (!body.entity) return res.status(400).json({ error: "entity is required" });
          return res.json(
            tools.envelope(
              snap,
              resolvedScope,
              tools.neighborhood(snap, { ...scope, entity: String(body.entity), depth: body.depth as number, kinds: body.kinds as string[] }),
            ),
          );
        case "metric":
          if (!body.metric) return res.status(400).json({ error: "metric is required" });
          return res.json(tools.envelope(snap, resolvedScope, tools.metric(snap, { ...scope, metric: String(body.metric) })));
        case "search":
          if (!body.query) return res.status(400).json({ error: "query is required" });
          return res.json(
            tools.envelope(
              snap,
              resolvedScope,
              tools.search(snap, { ...scope, query: String(body.query), types: body.types as string[], limit: body.limit as number }),
            ),
          );
        case "query":
          if (!opts.query) {
            return res.status(403).json({
              error: "SQL execution is disabled on this server. Start it with `registry serve --query` to enable the read-only query tool.",
            });
          }
          if (!body.sql) return res.status(400).json({ error: "sql is required" });
          return runQuery(
            { root, db: opts.db },
            { sql: String(body.sql), derived_from: body.derived_from as string[], limit: body.limit as number },
          ).then((r) => res.status(r.ok ? 200 : 400).json(tools.envelope(snap, resolvedScope, r)));
        default:
          return res.status(404).json({ error: `unknown tool '${req.params.name}'` });
      }
    } catch (e) {
      return res.status(500).json({ error: (e as Error).message });
    }
  });

  return { app, holder };
}
