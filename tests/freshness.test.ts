import { describe, expect, it } from "vitest";
import { computeFreshness, DEFAULT_POLICIES, daysBetween, kigaliDateString, toDateOnly } from "@/lib/freshness";

const NOW = new Date("2026-06-15T10:00:00Z");

describe("freshness computation", () => {
  it("handles timezone date helpers", () => {
    expect(kigaliDateString(NOW)).toBe("2026-06-15");
    expect(toDateOnly("2026-06-15T00:00:00.000Z")).toBe("2026-06-15");
    expect(toDateOnly("not-a-date")).toBeNull();
    expect(daysBetween("2026-06-01", "2026-06-15")).toBe(14);
  });

  it("classifies daily observations as fresh, aging or stale by age", () => {
    const policy = DEFAULT_POLICIES.market_observation;
    const fresh = computeFreshness(policy, { kind: "market_observation", observationDate: "2026-06-14" }, NOW);
    expect(fresh.status).toBe("fresh");
    expect(fresh.ageDays).toBe(1);

    const aging = computeFreshness(policy, { kind: "market_observation", observationDate: "2026-06-10" }, NOW);
    expect(aging.status).toBe("aging");
    expect(aging.ageDays).toBe(5);

    const stale = computeFreshness(policy, { kind: "market_observation", observationDate: "2026-06-08" }, NOW);
    expect(stale.status).toBe("stale");
    expect(stale.ageDays).toBe(7);
  });

  it("never labels a historical series stale just because it is old", () => {
    const result = computeFreshness(
      DEFAULT_POLICIES.statistical_series,
      { kind: "statistical_series", observationDate: "2015-01-01" },
      NOW,
    );
    expect(result.status).toBe("historical");
    expect(result.mode).toBe("historical");
  });

  it("returns unknown when no date is available", () => {
    const result = computeFreshness(null, { kind: "market_observation", observationDate: null }, NOW);
    expect(result.status).toBe("unknown");
    expect(result.ageDays).toBeNull();
  });
});
