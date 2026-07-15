import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { contextObjectSchema, registryConfigSchema } from "@smartbots/registry-core";
import type { ContextObject, GenerateContext } from "@smartbots/registry-core";
import { databricksAdapter } from "./index.js";

function obj(p: Partial<ContextObject> & { id: string; type: ContextObject["type"] }): ContextObject {
  return contextObjectSchema.parse({
    label: p.id,
    definition: "d",
    domain: "sales",
    owner: "Data Office",
    version: "1.0.0",
    effective_date: "2026-01-01",
    ...p,
  });
}

const ctx: GenerateContext = {
  config: registryConfigSchema.parse({ org: "Acme", domains: ["sales"] }),
  options: {},
};

describe("databricksAdapter", () => {
  const view = obj({
    id: "view.bakehouse",
    type: "metric_view",
    label: "Bakehouse",
    definition: "Bakehouse sales metrics",
    binding: {
      databricks: {
        source: "samples.bakehouse.sales_transactions",
        dimensions: [{ name: "product", expr: "source.product" }],
      },
    },
  });
  const revenue = obj({
    id: "metric.total_revenue",
    type: "metric",
    label: "Total Revenue",
    binding: { databricks: { view: "view.bakehouse", measure: { name: "total_revenue", expr: "SUM(source.totalPrice)" } } },
  });
  const count = obj({
    id: "metric.transaction_count",
    type: "metric",
    label: "Transaction Count",
    binding: { databricks: { view: "view.bakehouse", measure: { name: "transaction_count", expr: "COUNT(source.transactionID)" } } },
  });
  const term = obj({ id: "term.revenue", type: "business_term", label: "Revenue" });

  it("emits one Metric View per metric_view, gathering member measures", () => {
    const paths = databricksAdapter.generate([view, revenue, count, term], ctx).map((a) => a.path);
    expect(paths).toContain("sales/metric_views/bakehouse.yaml");
    expect(paths).toContain("sales/genie_instructions.md");
    // a bare metric does not emit its own view file
    expect(paths.some((p) => p.includes("total_revenue"))).toBe(false);
  });

  it("assembles the view YAML with source, dimensions, and all member measures", () => {
    const mv = databricksAdapter
      .generate([view, revenue, count], ctx)
      .find((a) => a.path === "sales/metric_views/bakehouse.yaml")!;
    const doc = parseYaml(mv.content);
    expect(doc.source).toBe("samples.bakehouse.sales_transactions");
    expect(doc.dimensions[0].name).toBe("product");
    expect(doc.measures.map((m: { name: string }) => m.name).sort()).toEqual([
      "total_revenue",
      "transaction_count",
    ]);
  });

  it("skips a metric_view with no members", () => {
    const empty = obj({ id: "view.empty", type: "metric_view", binding: { databricks: { source: "a.b.c" } } });
    const paths = databricksAdapter.generate([empty], ctx).map((a) => a.path);
    expect(paths.some((p) => p.includes("metric_views/empty"))).toBe(false);
  });

  it("lists the view and its member metrics in the Genie instructions", () => {
    const gi = databricksAdapter
      .generate([view, revenue, count], ctx)
      .find((a) => a.path === "sales/genie_instructions.md")!;
    expect(gi.content).toContain("Acme — sales Genie Space instructions");
    expect(gi.content).toContain("samples.bakehouse.sales_transactions");
    expect(gi.content).toContain("Total Revenue");
    expect(gi.content).toContain("SUM(source.totalPrice)");
  });

  it("renders relationships grouped by KG layer, with join hints", () => {
    const emp = obj({
      id: "entity.employee",
      type: "entity",
      label: "Employee",
      kind: "factual",
      source_mappings: [{ platform: "databricks", ref: "workspace.hr.dim_employee" }],
    });
    const dept = obj({
      id: "entity.department",
      type: "entity",
      label: "Department",
      kind: "factual",
      source_mappings: [{ platform: "databricks", ref: "workspace.hr.dim_department" }],
    });
    const memberOf = obj({
      id: "rel.member_of",
      type: "relationship",
      label: "Member Of",
      kind: "authority",
      definition: "The department an employee belongs to.",
      relation: { subject: "entity.employee", object: "entity.department", cardinality: "many_to_one", directed: true },
      binding: { databricks: { from_key: "department_id", to_key: "department_id" } },
    });
    const gi = databricksAdapter
      .generate([emp, dept, memberOf], ctx)
      .find((a) => a.path === "sales/genie_instructions.md")!;
    expect(gi.content).toContain("Relationships — how entities relate & join");
    expect(gi.content).toContain("### Authority");
    expect(gi.content).toContain("`entity.employee` → `entity.department` (many_to_one)");
    // physical join hint from the two entities' tables + the relationship's keys
    expect(gi.content).toContain("join `workspace.hr.dim_employee`.department_id = `workspace.hr.dim_department`.department_id");
  });
});
