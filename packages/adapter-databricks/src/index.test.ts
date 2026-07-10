import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { contextObjectSchema, registryConfigSchema } from "@smartbots/registry-core";
import type { ContextObject, GenerateContext } from "@smartbots/registry-core";
import { databricksAdapter } from "./index.js";

function obj(p: Partial<ContextObject> & { id: string; type: ContextObject["type"] }): ContextObject {
  return contextObjectSchema.parse({
    label: p.id,
    definition: "d",
    domain: "hr",
    owner: "HR Data Office",
    version: "1.0.0",
    effective_date: "2026-01-01",
    ...p,
  });
}

const ctx: GenerateContext = {
  config: registryConfigSchema.parse({ org: "Acme", domains: ["hr"] }),
  options: {},
};

describe("databricksAdapter", () => {
  const boundMetric = obj({
    id: "metric.headcount",
    type: "metric",
    label: "Headcount",
    definition: "Count of active employees.",
    counter_examples: ["Excludes contractors"],
    synonyms: ["FTE count"],
    binding: {
      databricks: {
        source: "workspace.hr.fct_headcount",
        filter: "is_active = true",
        dimensions: [{ name: "Department", expr: "department" }],
        measures: [{ name: "Headcount", expr: "COUNT(DISTINCT employee_id)" }],
      },
    },
  });
  const term = obj({ id: "term.active_employee", type: "business_term", label: "Active Employee" });
  const unboundMetric = obj({ id: "metric.attrition", type: "metric", label: "Attrition" });

  it("emits a deployable Metric View only for metrics with a binding", () => {
    const paths = databricksAdapter.generate([boundMetric, term, unboundMetric], ctx).map((a) => a.path);
    expect(paths).toContain("hr/metric_views/headcount.yaml");
    expect(paths).toContain("hr/genie_instructions.md");
    // no binding → no metric view for these
    expect(paths).not.toContain("hr/metric_views/attrition.yaml");
    expect(paths.some((p) => p.includes("active_employee"))).toBe(false);
  });

  it("renders a valid UC Metric View from the binding", () => {
    const mv = databricksAdapter
      .generate([boundMetric], ctx)
      .find((a) => a.path === "hr/metric_views/headcount.yaml")!;
    const doc = parseYaml(mv.content);
    expect(doc.version).toBe("0.1");
    expect(doc.source).toBe("workspace.hr.fct_headcount");
    expect(doc.filter).toBe("is_active = true");
    expect(doc.measures[0]).toEqual({ name: "Headcount", expr: "COUNT(DISTINCT employee_id)" });
    expect(doc.dimensions[0]).toEqual({ name: "Department", expr: "department" });
  });

  it("throws when a bound metric has no measures", () => {
    const bad = obj({
      id: "metric.bad",
      type: "metric",
      binding: { databricks: { source: "s.t", dimensions: [], measures: [] } },
    });
    expect(() => databricksAdapter.generate([bad], ctx)).toThrow(/measure/);
  });

  it("flows definitions, scope rules, and binding hints into Genie instructions", () => {
    const gi = databricksAdapter
      .generate([boundMetric, term], ctx)
      .find((a) => a.path === "hr/genie_instructions.md")!;
    expect(gi.content).toContain("Acme — hr Genie Space instructions");
    expect(gi.content).toContain("Excludes contractors");
    expect(gi.content).toContain("workspace.hr.fct_headcount");
    expect(gi.content).toContain("Query via the `headcount` Metric View.");
  });
});
