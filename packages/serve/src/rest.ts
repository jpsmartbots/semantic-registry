import { timingSafeEqual } from "node:crypto";
import express from "express";
import type { Express, NextFunction, Request, Response } from "express";
import { hasErrors, loadRegistry } from "@smartbots/registry-core";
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
  /** Shared secret clients must send as `Authorization: Bearer <token>`
   * (like Redis `requirepass`). Unset = no auth (fine on localhost only). */
  token?: string;
}

/** Mutable holder so /reload can hot-swap the snapshot without restarting. */
export interface SnapshotHolder {
  current: ServeSnapshot;
  reload(): ServeSnapshot;
}

/**
 * Startup serves whatever loads (there is no "last good" yet). A *reload* is
 * stricter: a registry with load errors (a YAML file saved mid-edit, a schema
 * violation) is refused and the previous snapshot stays live, so an agent never
 * sees a definition vanish because of a broken save.
 */
export function createHolder(root: string): SnapshotHolder {
  const holder: SnapshotHolder = {
    current: buildSnapshot(root),
    reload() {
      const loaded = loadRegistry(root);
      if (hasErrors(loaded.problems)) {
        const why = loaded.problems
          .filter((p) => p.severity === "error")
          .slice(0, 3)
          .map((p) => `${p.file ?? p.objectId ?? "registry"}: ${p.message}`)
          .join("; ");
        throw new Error(`registry has errors — not reloaded: ${why}`);
      }
      holder.current = buildSnapshot(root);
      return holder.current;
    },
  };
  return holder;
}

/** Constant-time bearer-token check; /healthz stays open for liveness probes. */
function requireToken(token: string) {
  const expected = Buffer.from(token);
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.path === "/healthz") return next();
    const m = /^Bearer\s+(.+)$/i.exec(req.get("authorization") ?? "");
    const given = Buffer.from(m?.[1] ?? "");
    if (given.length === expected.length && timingSafeEqual(given, expected)) return next();
    res.status(401).json({ error: "unauthorized: send `Authorization: Bearer <token>`" });
  };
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
  if (opts.token) app.use(requireToken(opts.token));
  app.use(express.json({ limit: "1mb" }));

  app.get("/healthz", (_req, res) => {
    res.json({ ok: true, registry_version: holder.current.fingerprint });
  });

  app.get("/api/manifest", (_req, res) => {
    const snap = holder.current;
    res.json(tools.envelope(snap, snap.domains, tools.manifest(snap)));
  });

  app.post("/api/reload", (_req, res) => {
    try {
      const snap = holder.reload();
      res.json({ ok: true, registry_version: snap.fingerprint, loaded_at: snap.loadedAt });
    } catch (e) {
      res.status(409).json({ ok: false, error: (e as Error).message, registry_version: holder.current.fingerprint });
    }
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
            { root, db: opts.db, registryVersion: snap.fingerprint },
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
