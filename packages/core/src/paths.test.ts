import { describe, expect, it } from "vitest";
import { idFor, objectRelPath, resolveType, slugFromName } from "./paths.js";
import { contextObjectSchema } from "./schema.js";
import { stringifyObject } from "./serialize.js";
import { parse as parseYaml } from "yaml";

describe("paths", () => {
  it("resolves type names and id prefixes", () => {
    expect(resolveType("term")).toBe("business_term");
    expect(resolveType("business_term")).toBe("business_term");
    expect(resolveType("rule")).toBe("business_rule");
    expect(resolveType("nope")).toBeNull();
  });

  it("derives slug, id, and file path", () => {
    expect(slugFromName("term.active_employee")).toBe("active_employee");
    expect(idFor("business_term", "active_employee")).toBe("term.active_employee");
    expect(objectRelPath("hr", "business_rule", "loa")).toBe("domains/hr/rules/loa.yaml");
  });

  it("supports the metric_view type", () => {
    expect(resolveType("view")).toBe("metric_view");
    expect(resolveType("metric_view")).toBe("metric_view");
    expect(idFor("metric_view", "bakehouse")).toBe("view.bakehouse");
    expect(objectRelPath("sales", "metric_view", "bakehouse")).toBe(
      "domains/sales/metric_views/bakehouse.yaml",
    );
  });
});

describe("stringifyObject", () => {
  it("round-trips through the schema", () => {
    const obj = contextObjectSchema.parse({
      id: "term.active_employee",
      type: "business_term",
      label: "Active Employee",
      definition: "FT/PT with active HRMS status.",
      domain: "hr",
      owner: "HR Data Office",
      version: "2.1.0",
      effective_date: "2026-01-15",
      counter_examples: ["Contractors excluded"],
      synonyms: ["active headcount"],
      references: ["entity.employee"],
    });
    const yaml = stringifyObject(obj);
    const reparsed = contextObjectSchema.parse(parseYaml(yaml));
    expect(reparsed).toEqual(obj);
    // stable field order: id first, definition before domain
    expect(yaml.indexOf("id:")).toBeLessThan(yaml.indexOf("definition:"));
    expect(yaml.indexOf("definition:")).toBeLessThan(yaml.indexOf("domain:"));
  });
});
