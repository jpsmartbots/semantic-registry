import { describe, expect, it } from "vitest";
import { contextObjectSchema, registryConfigSchema } from "@smartbots/registry-core";
import type { ContextObject, GenerateContext } from "@smartbots/registry-core";
import { claudeAdapter } from "./index.js";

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

describe("claudeAdapter", () => {
  const objects = [
    obj({
      id: "term.active_employee",
      type: "business_term",
      label: "Active Employee",
      definition: "FT and PT employees with active HRMS status.",
      counter_examples: ["Contractors excluded", "Approved LOA included"],
      synonyms: ["active headcount"],
    }),
    obj({ id: "entity.employee", type: "entity", label: "Employee" }),
  ];

  it("emits one context block and one MCP spec per domain", () => {
    const artifacts = claudeAdapter.generate(objects, ctx);
    expect(artifacts.map((a) => a.path)).toEqual(["hr.context.md", "hr.mcp.json"]);
  });

  it("includes definition and counter-examples in the context block", () => {
    const block = claudeAdapter.generate(objects, ctx).find((a) => a.path === "hr.context.md")!;
    expect(block.content).toContain("Active Employee");
    expect(block.content).toContain("FT and PT employees");
    expect(block.content).toContain("Contractors excluded");
    expect(block.content).toContain("Acme — hr context");
  });

  it("emits an MCP tool with an enum of object ids", () => {
    const spec = claudeAdapter.generate(objects, ctx).find((a) => a.path === "hr.mcp.json")!;
    const parsed = JSON.parse(spec.content);
    expect(parsed.tools[0].name).toBe("hr_context_lookup");
    expect(parsed.tools[0].inputSchema.properties.object_id.enum).toEqual([
      "entity.employee",
      "term.active_employee",
    ]);
  });

  it("renders the ontology and an ontology_query tool when relationships exist", () => {
    const dept = obj({ id: "entity.department", type: "entity", label: "Department" });
    const memberOf = obj({
      id: "rel.member_of",
      type: "relationship",
      label: "Member Of",
      kind: "authority",
      definition: "The department an employee belongs to.",
      relation: { subject: "entity.employee", object: "entity.department", cardinality: "many_to_one", directed: true },
    });
    const arts = claudeAdapter.generate([...objects, dept, memberOf], ctx);
    const block = arts.find((a) => a.path === "hr.context.md")!;
    expect(block.content).toContain("## Ontology (entities & relationships)");
    expect(block.content).toContain("Member Of → `entity.department` (many_to_one)");
    expect(block.content).toContain("### Relationships (by KG layer)");
    expect(block.content).toContain("**authority**");

    const spec = JSON.parse(arts.find((a) => a.path === "hr.mcp.json")!.content);
    const ontologyTool = spec.tools.find((t: { name: string }) => t.name === "hr_ontology_query");
    expect(ontologyTool).toBeDefined();
    expect(ontologyTool.inputSchema.properties.entity_id.enum).toContain("entity.department");
  });
});
