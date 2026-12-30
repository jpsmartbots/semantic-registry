import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { Registry } from "./authoring.js";

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "reg-author-"));
  writeFileSync(join(root, "registry.config.yaml"), "org: acme\nschema_version: 1\ndomains: [hr]\n");
});

describe("Registry (programmatic authoring)", () => {
  it("refuses a folder that is not a registry", () => {
    expect(() => Registry.open(tmpdir())).toThrow(/Not a registry/);
  });

  it("adds an object with defaults and writes it where `registry new` would", () => {
    const reg = Registry.open(root);
    const w = reg.add({
      type: "business_term",
      name: "active_employee",
      definition: "An employee on active payroll.",
      domain: "hr",
      synonyms: ["headcount"],
      counter_examples: ["Contractors"],
    });
    expect(w.id).toBe("term.active_employee");
    expect(w.file).toBe(join("domains", "hr", "terms", "active_employee.yaml"));
    expect(existsSync(join(root, w.file))).toBe(true);
    expect(w.object.label).toBe("Active Employee");
    expect(w.object.version).toBe("0.1.0");
    expect(w.object.status).toBe("draft");
    expect(readFileSync(join(root, w.file), "utf8")).toContain("synonyms:\n  - headcount");
    expect(reg.get("term.active_employee")?.definition).toBe("An employee on active payroll.");
  });

  it("rejects duplicates on add and invalid specs", () => {
    const reg = Registry.open(root);
    reg.add({ type: "business_term", name: "x", definition: "d", domain: "hr" });
    expect(() => reg.add({ type: "business_term", name: "x", definition: "d", domain: "hr" })).toThrow(/already exists/);
    expect(() => reg.add({ type: "business_term", definition: "d", domain: "hr" })).toThrow(/name/);
    expect(() => reg.add({ type: "business_term", name: "y", definition: "", domain: "hr" })).toThrow(/definition/);
  });

  it("upserts, lists, removes, and declares domains", () => {
    const reg = Registry.open(root);
    reg.add({ type: "business_term", name: "x", definition: "v1", domain: "hr" });
    reg.upsert({ type: "business_term", name: "x", definition: "v2", domain: "hr", version: "0.2.0" });
    expect(reg.get("term.x")?.definition).toBe("v2");
    expect(reg.list({ type: "business_term" })).toHaveLength(1);

    reg.addDomain("finance").addDomain("finance");
    expect(reg.config().domains).toEqual(["finance", "hr"]);
    reg.add({ type: "entity", name: "invoice", definition: "A bill.", domain: "finance", kind: "factual" });
    expect(reg.list({ domain: "finance" }).map((o) => o.id)).toEqual(["entity.invoice"]);

    expect(reg.remove("term.x")).toBe(true);
    expect(reg.remove("term.x")).toBe(false);
    expect(reg.list()).toHaveLength(1);
  });

  it("validate() reports errors (unresolved references) and ok otherwise", () => {
    const reg = Registry.open(root);
    reg.add({ type: "business_term", name: "x", definition: "d", domain: "hr", owner: "people-ops" });
    expect(reg.validate().ok).toBe(true);
    reg.add({ type: "business_term", name: "y", definition: "d", domain: "hr", references: ["term.missing"] });
    const v = reg.validate();
    expect(v.ok).toBe(false);
    expect(v.problems.some((p) => p.severity === "error")).toBe(true);
  });
});
