import { describe, expect, it } from "vitest";
import { affectedBy, buildDependencyGraph } from "./graph.js";
import { contextObjectSchema } from "./schema.js";
import type { ContextObject } from "./schema.js";

function obj(partial: Partial<ContextObject> & { id: string; type: ContextObject["type"] }): ContextObject {
  return contextObjectSchema.parse({
    label: partial.id,
    definition: "d",
    domain: "hr",
    owner: "o",
    version: "1.0.0",
    effective_date: "2026-01-01",
    ...partial,
  });
}

describe("dependency graph", () => {
  it("resolves entity names and explicit references", () => {
    const objects = [
      obj({ id: "entity.employee", type: "entity" }),
      obj({ id: "term.active_employee", type: "business_term", entities: ["employee"] }),
      obj({ id: "metric.headcount", type: "metric", references: ["term.active_employee"] }),
    ];
    const g = buildDependencyGraph(objects);
    expect([...g.forward.get("term.active_employee")!]).toEqual(["entity.employee"]);
    expect([...g.forward.get("metric.headcount")!]).toEqual(["term.active_employee"]);
    expect([...g.reverse.get("entity.employee")!]).toEqual(["term.active_employee"]);
  });

  it("computes transitive blast radius", () => {
    const objects = [
      obj({ id: "entity.employee", type: "entity" }),
      obj({ id: "term.active_employee", type: "business_term", entities: ["employee"] }),
      obj({ id: "metric.headcount", type: "metric", references: ["term.active_employee"] }),
    ];
    const g = buildDependencyGraph(objects);
    const affected = affectedBy(g, ["entity.employee"]);
    expect([...affected].sort()).toEqual(["metric.headcount", "term.active_employee"]);
  });
});
