import { describe, expect, it, vi } from "vitest";
import { contextObjectSchema } from "@smartbots/registry-core";
import type { ContextObject } from "@smartbots/registry-core";
import { cypherSchema, labelFor, objectsFromNeo4jSchema, relTypeFor } from "./cypher.js";
import { Neo4jClient } from "./client.js";

function obj(p: Partial<ContextObject> & { id: string; type: ContextObject["type"] }): ContextObject {
  return contextObjectSchema.parse({
    label: p.id,
    definition: "d",
    domain: "hr",
    owner: "o",
    version: "1.0.0",
    effective_date: "2026-01-01",
    ...p,
  });
}

describe("cypher naming", () => {
  it("maps entity ids to PascalCase labels and rel ids to UPPER_SNAKE", () => {
    expect(labelFor("entity.org_hierarchy")).toBe("OrgHierarchy");
    expect(relTypeFor("rel.reports_to")).toBe("REPORTS_TO");
  });
});

describe("cypherSchema", () => {
  const entities = [obj({ id: "entity.employee", type: "entity" }), obj({ id: "entity.department", type: "entity" })];
  const rels = [
    obj({
      id: "rel.member_of",
      type: "relationship",
      relation: { subject: "entity.employee", object: "entity.department", cardinality: "many_to_one", directed: true },
    }),
  ];

  it("emits a uniqueness constraint per entity and documents relationship types", () => {
    const { statements, script } = cypherSchema(entities, rels);
    expect(statements).toContain("CREATE CONSTRAINT constraint_employee_id IF NOT EXISTS FOR (n:Employee) REQUIRE n.id IS UNIQUE;");
    expect(statements).toContain("CREATE CONSTRAINT constraint_department_id IF NOT EXISTS FOR (n:Department) REQUIRE n.id IS UNIQUE;");
    expect(script).toContain("// (:Employee)-[:MEMBER_OF]->(:Department)   many_to_one");
  });
});

describe("objectsFromNeo4jSchema (import)", () => {
  it("builds draft entities + relationships from labels and rel patterns", () => {
    const objs = objectsFromNeo4jSchema({
      domain: "hr",
      nodeLabels: ["Employee", "Department"],
      rels: [{ type: "MEMBER_OF", from: "Employee", to: "Department" }],
      from: "neo4j",
    });
    const rel = objs.find((o) => o.id === "rel.member_of")!;
    expect(rel.type).toBe("relationship");
    expect(rel.relation?.subject).toBe("entity.employee");
    expect(rel.relation?.object).toBe("entity.department");
    expect(objs.filter((o) => o.type === "entity").map((o) => o.id).sort()).toEqual([
      "entity.department",
      "entity.employee",
    ]);
  });
});

describe("Neo4jClient", () => {
  it("posts cypher to the tx/commit endpoint with basic auth and parses rows", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe("https://demo.neo4j.io/db/neo4j/tx/commit");
      const headers = init!.headers as Record<string, string>;
      expect(headers.authorization).toMatch(/^Basic /);
      const body = JSON.parse(String(init!.body));
      expect(body.statements[0].statement).toBe("RETURN 1");
      return new Response(JSON.stringify({ results: [{ columns: ["1"], data: [{ row: [1] }] }], errors: [] }), { status: 200 });
    }) as unknown as typeof fetch;
    const client = new Neo4jClient({ host: "demo.neo4j.io", user: "neo4j", password: "pw", fetchImpl });
    expect(await client.ping()).toBe(true);
  });

  it("throws on a Neo4j error payload", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ results: [], errors: [{ code: "X", message: "bad cypher" }] }), { status: 200 }),
    ) as unknown as typeof fetch;
    const client = new Neo4jClient({ host: "h", user: "u", password: "p", fetchImpl });
    await expect(client.run("BAD")).rejects.toThrow(/bad cypher/);
  });
});
