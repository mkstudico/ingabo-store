import { describe, expect, it } from "vitest";
import { computeChange, decimalParts, changeSymbol } from "@/lib/change";

describe("computeChange (exact decimal strings)", () => {
  it("computes a positive change with exact decimal arithmetic", () => {
    const change = computeChange("850.00", "1020.50");
    expect(change).not.toBeNull();
    expect(change!.direction).toBe("up");
    expect(change!.absolute).toBe("170.5");
    expect(change!.percentRounded).toBe("20.1");
  });

  it("computes a negative change without floating point drift", () => {
    const change = computeChange("0.3", "0.1");
    expect(change).not.toBeNull();
    expect(change!.direction).toBe("down");
    expect(change!.absolute).toBe("-0.2");
  });

  it("returns flat for equal values", () => {
    const change = computeChange("1000.50", "1000.5");
    expect(change).toEqual({
      direction: "flat",
      absolute: "0",
      percent: "0",
      percentRounded: "0",
    });
  });

  it("returns null rather than inventing a percentage with zero or missing baseline", () => {
    expect(computeChange("0", "100")).toBeNull();
    expect(computeChange(null, "100")).toBeNull();
    expect(computeChange("100", null)).toBeNull();
    expect(computeChange("abc", "100")).toBeNull();
  });

  it("rejects malformed or overlong decimal strings", () => {
    expect(decimalParts("1e5")).toBeNull();
    expect(decimalParts("1".repeat(50))).toBeNull();
    expect(changeSymbol("down")).toBe("▼");
  });
});
