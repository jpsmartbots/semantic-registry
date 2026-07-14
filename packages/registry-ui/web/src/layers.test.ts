import { describe, expect, it } from "vitest";
import { colorForKind, kindsPresent, LAYER_COLORS } from "./layers";

describe("layers", () => {
  it("colors known layers and falls back for unknown/undefined", () => {
    expect(colorForKind("risk")).toBe(LAYER_COLORS.risk);
    expect(colorForKind("regulatory")).toBe("#888780");
    expect(colorForKind(undefined)).toBe("#888780");
  });

  it("orders present kinds by the standard layers, then extras", () => {
    expect(kindsPresent(["risk", "factual", undefined, "regulatory", "factual"])).toEqual([
      "factual",
      "risk",
      "regulatory",
    ]);
  });
});
