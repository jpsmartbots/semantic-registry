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
  const objects = [
    obj({
      id: "metric.headcount",
      type: "metric",
      label: "Headcount",
      definition: "Count of active employees.",
      counter_examples: ["Excludes contractors"],
      synonyms: ["FTE count"],
      source_mappings: [{ platform: "databricks", ref: "workspace.hr.dim_employee" }],
    }),
    obj({ id: "entity.employee", type: "entity", label: "Employee" }),
  ];

  it("emits genie instructions plus metric views for metric-like objects only", () => {
    const paths = databricksAdapter.generate(objects, ctx).map((a) => a.path);
    expect(paths).toEqual(["hr/genie_instructions.md", "hr/headcount.metric_view.yaml"]);
  });

  it("renders a valid metric-view yaml with source mappings", () => {
    const mv = databricksAdapter
      .generate(objects, ctx)
      .find((a) => a.path === "hr/headcount.metric_view.yaml")!;
    const doc = parseYaml(mv.content);
    expect(doc.name).toBe("headcount");
    expect(doc.filter_rules).toEqual(["Excludes contractors"]);
    expect(doc.source_mappings[0].ref).toBe("workspace.hr.dim_employee");
  });

  it("includes scope rules in the genie instructions", () => {
    const gi = databricksAdapter
      .generate(objects, ctx)
      .find((a) => a.path === "hr/genie_instructions.md")!;
    expect(gi.content).toContain("Excludes contractors");
    expect(gi.content).toContain("Acme — hr Genie Space instructions");
  });
});
