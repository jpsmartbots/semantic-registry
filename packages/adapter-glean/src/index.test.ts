import { describe, expect, it } from "vitest";
import { contextObjectSchema, registryConfigSchema } from "@smartbots/registry-core";
import type { ContextObject, GenerateContext } from "@smartbots/registry-core";
import { gleanAdapter } from "./index.js";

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

const objects = [
  obj({
    id: "term.active_employee",
    type: "business_term",
    label: "Active Employee",
    definition: "FT/PT employees with active HRMS status.",
    synonyms: ["active headcount"],
    counter_examples: ["Contractors excluded"],
    kind: undefined,
  }),
  obj({ id: "entity.employee", type: "entity", label: "Employee", kind: "factual" }),
  obj({
    id: "rel.reports_to",
    type: "relationship",
    label: "Reports To",
    kind: "authority",
    relation: { subject: "entity.employee", object: "entity.employee", cardinality: "many_to_one", directed: true },
  }),
];

describe("gleanAdapter", () => {
  it("emits a glossary and a Glean documents payload per domain", () => {
    const paths = gleanAdapter.generate(objects, ctx).map((a) => a.path);
    expect(paths).toEqual(["hr.glean.json", "hr.glossary.md"]);
  });

  it("glossary includes definitions, synonyms, and relationships", () => {
    const gloss = gleanAdapter.generate(objects, ctx).find((a) => a.path === "hr.glossary.md")!;
    expect(gloss.content).toContain("Acme — hr glossary");
    expect(gloss.content).toContain("FT/PT employees with active HRMS status.");
    expect(gloss.content).toContain("Also known as: active headcount");
    expect(gloss.content).toContain("Reports To → entity.employee (many_to_one)");
  });

  it("renders a controlled-vocabulary value set with aliases", () => {
    const region = obj({
      id: "term.region",
      type: "business_term",
      label: "Region",
      values: [{ value: "us-east-1", aliases: ["North Virginia"] }, { value: "eu-west-1", aliases: ["Ireland"] }],
    });
    const gloss = gleanAdapter.generate([region], ctx).find((a) => a.path === "hr.glossary.md")!;
    expect(gloss.content).toContain("Allowed values: us-east-1 (aka North Virginia), eu-west-1 (aka Ireland)");
  });

  it("documents payload has one doc per object with governance customProperties", () => {
    const spec = JSON.parse(gleanAdapter.generate(objects, ctx).find((a) => a.path === "hr.glean.json")!.content);
    expect(spec.datasource).toBe("semantic_registry_hr");
    expect(spec.documents.length).toBe(3);
    const emp = spec.documents.find((d: { id: string }) => d.id === "entity.employee");
    expect(emp.title).toBe("Employee");
    expect(emp.permissions.allowAnonymousAccess).toBe(true);
    const kind = emp.customProperties.find((p: { name: string }) => p.name === "kind");
    expect(kind.value).toBe("factual");
  });
});
