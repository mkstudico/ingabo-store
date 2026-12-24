import { describe, expect, it } from "vitest";
import { validatePrice, normalizeUnit, unitDimension } from "@/lib/validation";
import type { NormalizedPrice } from "@/collectors/types";

const product = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "maize",
  name: "Maize",
  category: "Food",
  defaultUnit: "kg",
  active: true,
};
const market = {
  id: "22222222-2222-4222-8222-222222222222",
  slug: "kimironko",
  name: "Kimironko",
  district: "Gasabo",
  province: "Kigali City",
};
const NOW = new Date("2026-06-15T10:00:00Z");
const baseCtx = {
  sourceCode: "tangabid",
  product,
  market,
  marketWasProvided: true,
  redistributionApproved: true,
  comparableLatest: null,
  now: NOW,
};
const baseRecord: NormalizedPrice = {
  externalId: "rec-1",
  kind: "market_observation",
  channel: "retail",
  price: "850.00",
  currency: "RWF",
  unit: "kg",
  observationDate: "2026-06-14",
  raw: { any: "payload" },
};

describe("price validation", () => {
  it("normalizes units and classifies dimensions", () => {
    expect(normalizeUnit("KG")).toBe("kg");
    expect(unitDimension("kg")).toBe("mass");
    expect(unitDimension("litre")).toBe("volume");
  });

  it("approves a clean, in-policy market observation", () => {
    const result = validatePrice(baseRecord, baseCtx);
    expect(result.valid).toBe(true);
    expect(result.requiresReview).toBe(false);
    expect(result.reviewStatus).toBe("approved");
    expect(result.normalized?.price).toBe("850");
  });

  it("rejects invalid prices, bad dates and contradictory tariff records", () => {
    const badPrice = validatePrice({ ...baseRecord, price: "-5" }, baseCtx);
    expect(badPrice.valid).toBe(false);
    expect(badPrice.errors.some((e) => e.code === "invalid_price")).toBe(true);

    const future = validatePrice({ ...baseRecord, observationDate: "2027-01-01" }, baseCtx);
    expect(future.valid).toBe(false);

    const badKind = validatePrice({ ...baseRecord, kind: "international_benchmark", channel: "retail" }, baseCtx);
    expect(badKind.valid).toBe(false);
  });

  it("flags suspicious jumps for review rather than silently approving", () => {
    const jump = validatePrice(
      { ...baseRecord, price: "85000" },
      { ...baseCtx, comparableLatest: { price: "850", currency: "RWF", unit: "kg" } },
    );
    expect(jump.requiresReview).toBe(true);
    expect(jump.reviewStatus).toBe("pending");
    expect(jump.flags.length).toBeGreaterThan(0);
  });

  it("forces human review for official-tariff document extraction", () => {
    const tariff = validatePrice(
      {
        ...baseRecord,
        kind: "official_tariff",
        channel: "regulated_maximum",
        observationDate: undefined,
        effectiveFrom: "2026-06-01T00:00:00.000Z",
        forceReview: true,
      },
      baseCtx,
    );
    expect(tariff.valid).toBe(true);
    expect(tariff.requiresReview).toBe(true);
    expect(tariff.reviewStatus).toBe("pending");
    expect(tariff.flags.some((f) => f.code === "manual_verification_required")).toBe(true);
  });

  it("requires review when redistribution is not approved", () => {
    const result = validatePrice(baseRecord, { ...baseCtx, redistributionApproved: false });
    expect(result.reviewStatus).toBe("pending");
    expect(result.flags.some((f) => f.code === "redistribution_not_approved")).toBe(true);
  });
});
