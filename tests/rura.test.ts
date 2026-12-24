import { describe, expect, it } from "vitest";
import { extractRuraCandidates } from "@/collectors/rura";

describe("RURA tariff candidate extraction", () => {
  it("extracts per-litre fuel prices with an RWF marker and preserves the line", () => {
    const text = [
      "Rwanda Utilities Regulatory Authority",
      "Fuel prices effective 10 June 2026",
      "Petrol: RWF 1,698 per litre",
      "Diesel: RWF 1,590 per litre",
      "Kerosene: RWF 1,590 per litre",
    ].join("\n");
    const candidates = extractRuraCandidates(text);
    const petrol = candidates.find((c) => c.slug === "petrol");
    expect(petrol).toBeDefined();
    expect(petrol?.price).toBe("1698");
    expect(petrol?.unit).toBe("litre");
    expect(petrol?.line).toContain("Petrol");

    const diesel = candidates.find((c) => c.slug === "diesel");
    expect(diesel?.price).toBe("1590");
    expect(diesel?.unit).toBe("litre");

    const kerosene = candidates.find((c) => c.slug === "kerosene");
    expect(kerosene?.price).toBe("1590");
  });

  it("distinguishes LPG per-kilogram lines from per-cylinder lines", () => {
    const kg = extractRuraCandidates("LPG: RWF 1,250 per kg");
    expect(kg[0]?.slug).toBe("lpg");
    expect(kg[0]?.unit).toBe("kg");

    const cylinder = extractRuraCandidates("LPG 12 kg cylinder: RWF 25,000 per cylinder");
    expect(cylinder[0]?.slug).toBe("lpg");
    expect(cylinder[0]?.unit).toBe("cylinder");
    expect(cylinder[0]?.price).toBe("25000");
  });

  it("skips lines without plausible amounts and treats years as dates, not prices", () => {
    const candidates = extractRuraCandidates(
      "Petrol prices were reviewed in 2026 under the tariff framework\nFuel price list published on 3 January 2026",
    );
    // "Fuel price list" line has no amount; "Petrol" line only contains a year.
    expect(candidates).toEqual([]);
  });
});
