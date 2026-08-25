import { cpSync, existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildSnapshot } from "./snapshot.js";
import type { ServeSnapshot } from "./snapshot.js";
import { bootstrap, define, metric, neighborhood, resolveValue, search } from "./tools.js";
import { createServeApp } from "./rest.js";
import { createHolder } from "./rest.js";
import { buildMcpServer } from "./mcp.js";
import { runQuery, validateSql } from "./query.js";

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), "../../../examples/org-hr");

let root: string;
let snap: ServeSnapshot;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "reg-serve-"));
  cpSync(FIXTURE, root, { recursive: true });
  snap = buildSnapshot(root);
});

describe("snapshot index", () => {
  it("builds a fingerprinted index with lexicon and value sets", () => {
    expect(snap.fingerprint).toMatch(/^sha256:/);
    expect(snap.objects.length).toBe(10);
    expect(snap.lexicon.get("active fte")).toEqual(["term.active_employee"]);
    // "active headcount" is claimed by BOTH the metric and the term in the fixture
    expect(snap.lexicon.get("active headcount")).toEqual(
      expect.arrayContaining(["metric.headcount", "term.active_employee"]),
    );
    expect(snap.valueIndex.has("term.employment_type")).toBe(true);
  });
});

describe("define", () => {
  it("resolves by id, label, and synonym", () => {
    expect((define(snap, { term: "term.active_employee" }) as { object: { id: string } }).object.id).toBe("term.active_employee");
    expect((define(snap, { term: "Active Employee" }) as { object: { id: string } }).object.id).toBe("term.active_employee");
    const bySyn = define(snap, { term: "active FTE" }) as { found: boolean; object: { counter_examples: string[] } };
    expect(bySyn.found).toBe(true);
    expect(bySyn.object.counter_examples.length).toBeGreaterThan(0);
  });

  it("returns candidates instead of guessing when a name is ambiguous", () => {
    // Both metric.headcount and term.active_employee claim "active headcount".
    const amb = define(snap, { term: "active headcount" }) as { found: boolean; ambiguous: boolean; candidates: { id: string }[] };
    expect(amb.found).toBe(false);
    expect(amb.ambiguous).toBe(true);
    expect(amb.candidates.map((c) => c.id).sort()).toEqual(["metric.headcount", "term.active_employee"]);
  });

  it("returns suggestions (not a guess) on a miss, and logs feedback", () => {
    const miss = define(snap, { term: "totally unknown concept" }) as { found: boolean; suggestions: unknown[] };
    expect(miss.found).toBe(false);
    const log = join(root, ".smartbots", "serve-feedback.jsonl");
    expect(existsSync(log)).toBe(true);
    expect(readFileSync(log, "utf8")).toContain("totally unknown concept");
  });
});

describe("resolve_value", () => {
  it("canonicalizes via alias, case/punctuation-insensitively", () => {
    const r = resolveValue(snap, { field: "employment type", value: "FT" }) as { resolved: boolean; canonical: string; matched_via: string };
    expect(r.resolved).toBe(true);
    expect(r.canonical).toBe("full_time");
    expect(r.matched_via).toBe("alias");
    const r2 = resolveValue(snap, { field: "employment_type", value: "Part Time" }) as { canonical: string };
    expect(r2.canonical).toBe("part_time");
  });

  it("returns the candidate vocabulary on a miss", () => {
    const r = resolveValue(snap, { field: "employment type", value: "gig" }) as { resolved: boolean; candidates: { value: string }[] };
    expect(r.resolved).toBe(false);
    expect(r.candidates.map((c) => c.value)).toContain("full_time");
  });
});

describe("neighborhood", () => {
  it("returns the subgraph and attached objects around an entity", () => {
    const n = neighborhood(snap, { entity: "employee" }) as {
      found: boolean;
      nodes: { id: string }[];
      edges: { id: string }[];
      attached: { id: string }[];
    };
    expect(n.found).toBe(true);
    expect(n.nodes.map((x) => x.id)).toContain("entity.department");
    expect(n.edges.map((e) => e.id)).toEqual(expect.arrayContaining(["rel.reports_to", "rel.member_of"]));
    expect(n.attached.map((a) => a.id)).toContain("term.active_employee");
  });
});

describe("metric + search + bootstrap", () => {
  it("resolves a metric with its binding", () => {
    const m = metric(snap, { metric: "headcount" }) as { found: boolean; object: { id: string; binding?: unknown } };
    expect(m.found).toBe(true);
    expect(m.object.id).toBe("metric.headcount");
  });

  it("search ranks exact label matches first", () => {
    const s = search(snap, { query: "employee" });
    expect(s.results[0]!.id).toBe("entity.employee");
    expect(s.results.map((r) => r.id)).toContain("term.active_employee");
  });

  it("bootstrap returns ontology + hot terms with value sets + full index", () => {
    const b = bootstrap(snap, {});
    expect(b.ontology.nodes.length).toBe(3);
    expect(b.ontology.edges.length).toBe(2);
    expect(b.index.length).toBe(10);
    const et = b.hot_terms.find((t) => t.id === "term.employment_type");
    expect(et?.values?.length).toBeGreaterThan(0);
  });

  it("scoping by domains filters everything", () => {
    const b = bootstrap(snap, { domains: ["not_a_domain"] });
    expect(b.index.length).toBe(0);
    expect(b.ontology.nodes.length).toBe(0);
  });
});

describe("REST transport", () => {
  let server: Server;
  let base: string;

  beforeAll(async () => {
    const { app } = createServeApp(root);
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    base = `http://localhost:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server?.close());

  it("serves manifest + tools with the versioned envelope", async () => {
    const man = await (await fetch(`${base}/api/manifest`)).json();
    expect(man.registry_version).toMatch(/^sha256:/);
    expect(man.result.counts_by_type.business_term).toBeGreaterThan(0);

    const res = await fetch(`${base}/api/tools/define`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ term: "active FTE" }),
    });
    const body = await res.json();
    expect(body.registry_version).toMatch(/^sha256:/);
    expect(body.result.object.id).toBe("term.active_employee");

    const bad = await fetch(`${base}/api/tools/nope`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(bad.status).toBe(404);
  });
});

describe("MCP server", () => {
  it("builds with the seven registered tools", () => {
    const holder = createHolder(root);
    const server = buildMcpServer(holder);
    expect(server).toBeTruthy();
  });

  it("builds with the optional query tool enabled", () => {
    const holder = createHolder(root);
    expect(buildMcpServer(holder, { query: true })).toBeTruthy();
  });
});

describe("query (optional execution leg)", () => {
  it("validateSql allows only single read-only SELECT/WITH statements", () => {
    expect(validateSql("SELECT 1").ok).toBe(true);
    expect(validateSql("WITH t AS (SELECT 1) SELECT * FROM t").ok).toBe(true);
    expect(validateSql("DROP TABLE x").ok).toBe(false);
    expect(validateSql("INSERT INTO x VALUES (1)").ok).toBe(false);
    expect(validateSql("SELECT 1; SELECT 2").ok).toBe(false);
    expect(validateSql("SELECT * FROM t WHERE note = 'update'").ok).toBe(false); // keyword guard is conservative
    expect(validateSql("").ok).toBe(false);
  });

  it("applies the row cap when no LIMIT present, and respects an existing one", () => {
    const wrapped = validateSql("SELECT * FROM t", 50);
    expect(wrapped.sql).toContain("LIMIT 50");
    expect(wrapped.sql).toContain("AS __q");
    const kept = validateSql("SELECT * FROM t LIMIT 5");
    expect(kept.sql).toBe("SELECT * FROM t LIMIT 5");
  });

  it("runQuery executes via an injected client and audit-logs the meaning trail", async () => {
    const calls: string[] = [];
    const client = {
      execute: async (sql: string) => {
        calls.push(sql);
        return { columns: ["revenue"], rows: [["1234.5"]] };
      },
    };
    const r = await runQuery({ root, client }, { sql: "SELECT SUM(x) AS revenue FROM t", derived_from: ["metric.revenue"] });
    expect(r.ok).toBe(true);
    expect(r.rows).toEqual([["1234.5"]]);
    expect(calls[0]).toContain("LIMIT 100");
    const log = readFileSync(join(root, ".smartbots", "serve-query-log.jsonl"), "utf8");
    expect(log).toContain("metric.revenue");
  });

  it("REST refuses the query tool unless enabled, and validates when enabled", async () => {
    const { app: offApp } = createServeApp(root);
    const off = await new Promise<Server>((resolve) => {
      const s = offApp.listen(0, () => resolve(s));
    });
    const offBase = `http://localhost:${(off.address() as AddressInfo).port}`;
    const denied = await fetch(`${offBase}/api/tools/query`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sql: "SELECT 1" }),
    });
    expect(denied.status).toBe(403);
    off.close();

    const { app: onApp } = createServeApp(root, { query: true });
    const on = await new Promise<Server>((resolve) => {
      const s = onApp.listen(0, () => resolve(s));
    });
    const onBase = `http://localhost:${(on.address() as AddressInfo).port}`;
    const badSql = await fetch(`${onBase}/api/tools/query`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sql: "DROP TABLE x" }),
    });
    expect(badSql.status).toBe(400);
    expect((await badSql.json()).result.error).toContain("only SELECT");
    on.close();
  });
});
