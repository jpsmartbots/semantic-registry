import { describe, expect, it } from "vitest";
import { classifyVersionChange, compareSemver, isBreaking, parseSemver } from "./version.js";

describe("semver", () => {
  it("parses valid versions", () => {
    expect(parseSemver("2.1.3")).toEqual({ major: 2, minor: 1, patch: 3 });
  });

  it("rejects invalid versions", () => {
    expect(parseSemver("2.1")).toBeNull();
    expect(parseSemver("v2.1.3")).toBeNull();
  });

  it("compares versions", () => {
    expect(compareSemver("1.0.0", "2.0.0")).toBeLessThan(0);
    expect(compareSemver("2.1.0", "2.0.9")).toBeGreaterThan(0);
    expect(compareSemver("1.2.3", "1.2.3")).toBe(0);
  });
});

describe("classifyVersionChange", () => {
  it("detects new and removed", () => {
    expect(classifyVersionChange(null, "1.0.0")).toBe("new");
    expect(classifyVersionChange("1.0.0", null)).toBe("removed");
  });

  it("detects major/minor/patch", () => {
    expect(classifyVersionChange("1.0.0", "2.0.0")).toBe("major");
    expect(classifyVersionChange("1.0.0", "1.1.0")).toBe("minor");
    expect(classifyVersionChange("1.0.0", "1.0.1")).toBe("patch");
    expect(classifyVersionChange("1.0.0", "1.0.0")).toBe("none");
  });

  it("classifies breaking changes", () => {
    expect(isBreaking("major")).toBe(true);
    expect(isBreaking("removed")).toBe(true);
    expect(isBreaking("minor")).toBe(false);
  });
});
