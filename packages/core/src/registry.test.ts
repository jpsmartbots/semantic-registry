import { describe, expect, it } from "vitest";
import { registryConfigSchema } from "./config.js";
import { hashObject } from "./hash.js";
import type { LoadedRegistry } from "./load.js";
import { buildManifest } from "./manifest.js";
import { buildDependencyGraph } from "./graph.js";
import { hasChanges, plan } from "./plan.js";
import { contextObjectSchema } from "./schema.js";
import type { ContextObject } from "./schema.js";
import { validateRegistry } from "./validate.js";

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

function loaded(objects: ContextObject[], domains = ["hr"]): LoadedRegistry {
  return {
    root: "/tmp/reg",
    config: registryConfigSchema.parse({ org: "acme", domains }),
    adapters: { adapters: {} },
    objects,
    index: new Map(objects.map((o) => [o.id, o])),
    files: new Map(objects.map((o) => [o.id, `domains/hr/${o.id}.yaml`])),
    problems: [],
  };
}

describe("validateRegistry", () => {
  it("flags orphaned references as errors", () => {
    const reg = loaded([obj({ id: "metric.headcount", type: "metric", references: ["term.missing"] })]);
    const problems = validateRegistry(reg);
    expect(problems.some((p) => p.code === "orphaned-ref" && p.severity === "error")).toBe(true);
  });

  it("warns on id/type prefix mismatch and unknown domain", () => {
    const reg = loaded([obj({ id: "term.thing", type: "metric", domain: "finance" })]);
    const problems = validateRegistry(reg);
    expect(problems.some((p) => p.code === "id-prefix")).toBe(true);
    expect(problems.some((p) => p.code === "unknown-domain")).toBe(true);
  });

  it("detects a changed definition without a version bump", () => {
    const original = obj({ id: "term.active_employee", type: "business_term", definition: "v1" });
    const manifest = buildManifest([original]);
    const edited = obj({ id: "term.active_employee", type: "business_term", definition: "v2" });
    const problems = validateRegistry(loaded([edited]), manifest);
    expect(problems.some((p) => p.code === "unbumped-change")).toBe(true);
  });

  it("detects version downgrades", () => {
    const published = obj({ id: "term.x", type: "business_term", version: "2.0.0" });
    const manifest = buildManifest([published]);
    const downgraded = obj({ id: "term.x", type: "business_term", version: "1.0.0" });
    const problems = validateRegistry(loaded([downgraded]), manifest);
    expect(problems.some((p) => p.code === "version-downgrade")).toBe(true);
  });

  it("stays clean when a bumped version accompanies a changed definition", () => {
    const original = obj({ id: "term.x", type: "business_term", definition: "v1", version: "1.0.0" });
    const manifest = buildManifest([original]);
    const bumped = obj({ id: "term.x", type: "business_term", definition: "v2", version: "1.1.0" });
    const problems = validateRegistry(loaded([bumped]), manifest);
    expect(problems.filter((p) => p.severity === "error")).toHaveLength(0);
  });
});

describe("metric_view container model", () => {
  const view = obj({
    id: "view.bakehouse",
    type: "metric_view",
    binding: { databricks: { source: "samples.bakehouse.sales_transactions", dimensions: [] } },
  });
  const revenue = obj({
    id: "metric.total_revenue",
    type: "metric",
    binding: { databricks: { view: "view.bakehouse", measure: { name: "total_revenue", expr: "SUM(x)" } } },
  });

  it("validates a view + member metric cleanly", () => {
    const problems = validateRegistry(loaded([view, revenue], ["hr"]));
    expect(problems.some((p) => p.severity === "error")).toBe(false);
  });

  it("errors when a metric's view does not exist", () => {
    const orphan = obj({
      id: "metric.x",
      type: "metric",
      binding: { databricks: { view: "view.missing", measure: { name: "x", expr: "SUM(y)" } } },
    });
    const problems = validateRegistry(loaded([orphan]));
    expect(problems.some((p) => p.code === "orphaned-ref" && p.severity === "error")).toBe(true);
  });

  it("errors when a metric_view has no source", () => {
    const bad = obj({ id: "view.bad", type: "metric_view", binding: { databricks: { measure: undefined } } });
    const problems = validateRegistry(loaded([bad]));
    expect(problems.some((p) => p.code === "binding-source-required")).toBe(true);
  });

  it("links metric -> view in the dependency graph", () => {
    const g = buildDependencyGraph([view, revenue]);
    expect([...g.forward.get("metric.total_revenue")!]).toContain("view.bakehouse");
    expect([...g.reverse.get("view.bakehouse")!]).toContain("metric.total_revenue");
  });
});

describe("relationships (knowledge graph ontology)", () => {
  const employee = obj({ id: "entity.employee", type: "entity" });
  const department = obj({ id: "entity.department", type: "entity" });
  const reportsTo = obj({
    id: "rel.reports_to",
    type: "relationship",
    relation: { subject: "entity.employee", object: "entity.employee", cardinality: "many_to_one", directed: true },
  });

  it("validates a relationship between existing entities", () => {
    const problems = validateRegistry(loaded([employee, reportsTo]));
    expect(problems.some((p) => p.severity === "error")).toBe(false);
  });

  it("errors on a relationship endpoint that does not exist", () => {
    const bad = obj({
      id: "rel.x",
      type: "relationship",
      relation: { subject: "entity.employee", object: "entity.missing", cardinality: "one_to_one", directed: true },
    });
    const problems = validateRegistry(loaded([employee, bad]));
    expect(problems.some((p) => p.code === "orphaned-ref" && p.severity === "error")).toBe(true);
  });

  it("warns when an endpoint is not an entity", () => {
    const term = obj({ id: "term.x", type: "business_term" });
    const rel = obj({
      id: "rel.y",
      type: "relationship",
      relation: { subject: "entity.employee", object: "term.x", cardinality: "one_to_one", directed: true },
    });
    const problems = validateRegistry(loaded([employee, term, rel]));
    expect(problems.some((p) => p.code === "relation-non-entity")).toBe(true);
  });

  it("links relationship -> its entities in the dependency graph", () => {
    const g = buildDependencyGraph([employee, department, reportsTo]);
    expect([...g.forward.get("rel.reports_to")!]).toContain("entity.employee");
    expect([...g.reverse.get("entity.employee")!]).toContain("rel.reports_to");
  });

  it("warns on a duplicate value in a value set", () => {
    const dup = obj({
      id: "term.region",
      type: "business_term",
      values: [{ value: "us-east-1", aliases: ["North Virginia"] }, { value: "us-east-1", aliases: [] }],
    });
    const problems = validateRegistry(loaded([dup]));
    expect(problems.some((p) => p.code === "duplicate-value" && p.severity === "warning")).toBe(true);
    expect(problems.some((p) => p.severity === "error")).toBe(false);
  });

  it("accepts a standard KG layer and warns on an unknown one", () => {
    const known = obj({ id: "entity.a", type: "entity", kind: "risk" });
    expect(validateRegistry(loaded([known])).some((p) => p.code === "unknown-kind")).toBe(false);
    const custom = obj({ id: "entity.b", type: "entity", kind: "regulatory" });
    const problems = validateRegistry(loaded([custom]));
    expect(problems.some((p) => p.code === "unknown-kind" && p.severity === "warning")).toBe(true);
    expect(problems.some((p) => p.severity === "error")).toBe(false);
  });
});

describe("plan", () => {
  it("classifies added, changed, and blast radius", () => {
    const employeeV1 = obj({ id: "entity.employee", type: "entity", version: "1.0.0" });
    const term = obj({
      id: "term.active_employee",
      type: "business_term",
      entities: ["employee"],
      target_platforms: ["claude"],
    });
    const manifest = buildManifest([employeeV1, term]);

    const employeeV2 = obj({ id: "entity.employee", type: "entity", version: "2.0.0" });
    const result = plan(loaded([employeeV2, term]), manifest);

    expect(hasChanges(result)).toBe(true);
    expect(result.changed.map((c) => c.id)).toEqual(["entity.employee"]);
    expect(result.changed[0]!.level).toBe("major");
    expect(result.breakingCount).toBe(1);
    expect(result.affectedObjects).toContain("term.active_employee");
    expect(result.affectedPlatforms).toContain("claude");
  });

  it("reports no changes when nothing moved", () => {
    const a = obj({ id: "term.x", type: "business_term" });
    const manifest = buildManifest([a]);
    const result = plan(loaded([a]), manifest);
    expect(hasChanges(result)).toBe(false);
  });

  it("treats everything as added with no manifest", () => {
    const a = obj({ id: "term.x", type: "business_term" });
    const result = plan(loaded([a]));
    expect(result.added.map((c) => c.id)).toEqual(["term.x"]);
  });
});

describe("hashObject", () => {
  it("is stable across key order and ignores version", () => {
    const a = obj({ id: "term.x", type: "business_term", version: "1.0.0", synonyms: ["a", "b"] });
    const b = obj({ id: "term.x", type: "business_term", version: "9.9.9", synonyms: ["a", "b"] });
    expect(hashObject(a)).toBe(hashObject(b));
  });

  it("ignores provenance (origin is not meaning)", () => {
    const bare = obj({ id: "term.x", type: "business_term", definition: "d" });
    const sourced = obj({
      id: "term.x",
      type: "business_term",
      definition: "d",
      provenance: [{ source: "workshop 2026-06-12", quote: "we call it RCF" }],
    });
    expect(hashObject(sourced)).toBe(hashObject(bare));
  });

  it("ignores lifecycle metadata so approving a draft is not an unversioned change", () => {
    const draft = obj({ id: "term.x", type: "business_term", definition: "d", status: "draft", owner: "" });
    const approved = obj({
      id: "term.x",
      type: "business_term",
      definition: "d",
      status: "approved",
      owner: "HR Data Office",
      effective_date: "2027-01-01",
    });
    expect(hashObject(approved)).toBe(hashObject(draft));
  });
});

describe("owner governance", () => {
  it("allows a draft with no owner (warning, not error)", () => {
    const reg = loaded([obj({ id: "term.x", type: "business_term", status: "draft", owner: "" })]);
    const problems = validateRegistry(reg);
    expect(problems.some((p) => p.code === "owner-missing" && p.severity === "warning")).toBe(true);
    expect(problems.some((p) => p.severity === "error")).toBe(false);
  });

  it("requires an owner to approve", () => {
    const reg = loaded([obj({ id: "term.x", type: "business_term", status: "approved", owner: "" })]);
    const problems = validateRegistry(reg);
    expect(problems.some((p) => p.code === "owner-required" && p.severity === "error")).toBe(true);
  });
});
