import { describe, expect, it } from "vitest";
import {
  extractRuraCandidates,
  extractRuraEffectiveDate,
  isFuelTariffLink,
  selectFuelTariffLinks,
} from "@/collectors/rura";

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

  it("extracts the April 2026 RURA communiqué headline caps from OCR text", () => {
    const ocrText = [
      "The Rwanda Utilities Regulatory Authority (RURA) informs the public that, effective",
      "4 April 2026 at 6:00 am, the maximum retail prices for petroleum products,",
      "inclusive of Value Added Tax (VAT), are revised as follows:",
      "« Gasoline (Petrol): Not exceeding 2,303 Frw/L",
      "+ Diesel: Not exceeding 2,205 Frw/L",
      "City of Kigali: 59.28 Frw per passenger per kilometre",
    ].join("\n");
    const candidates = extractRuraCandidates(ocrText);
    expect(candidates.map((c) => [c.slug, c.price, c.unit])).toEqual([
      ["petrol", "2303", "litre"],
      ["diesel", "2205", "litre"],
    ]);
    expect(extractRuraEffectiveDate(ocrText)).toBe("2026-04-04");
  });

  it("reads Kinyarwanda dates and ignores passenger-kilometre fares", () => {
    const text = [
      "guhera ku wa 4 Mata 2026, saa kumi n'ebyiri",
      "Lisansi ntigomba kurenga Amafaranga y'u Rwanda 2,303 kuri Litiro",
      "Mazutu: 41.58 FRW ku mugenzi ku kilometero",
    ].join("\n");
    expect(extractRuraEffectiveDate(text)).toBe("2026-04-04");
    const candidates = extractRuraCandidates(text);
    expect(candidates.find((c) => c.slug === "petrol")?.price).toBe("2303");
    expect(candidates.find((c) => c.slug === "diesel")).toBeUndefined();
  });

  it("finds the LPG retail cap on a follow-up line and skips wholesale/plant prices", () => {
    const text = [
      "In consideration of the current prices at the international market of Liquefied Petroleum Gas (LPG), also known as cooking gas; Rwanda Utilities Regulatory Authority (RURA) informs the public that the LPG prices, effective from December 15th, 2021 are capped as follows: 1) The maximum retail price is set at 1,260Frw/Kg; 2) The maximum wholesale price is set at 1,220Frw/Kg;",
      "3) The maximum price at the cylinder filling plant is set at 1,151Frw/Kg.",
    ].join("\n");
    const candidates = extractRuraCandidates(text);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({ slug: "lpg", price: "1260", unit: "kg" });
  });

  it("selects only same-site fuel PDFs and prioritises current pump notices", () => {
    const pageUrl = "https://www.rura.rw/publications/tariffs";
    const anchors = [
      {
        url: "https://www.rura.rw/fileadmin/user_upload/RURA/Announcements/Communique_for_Fuel_Pump_prices_as_of_February_2025.pdf",
        title: "Current Applicable Fuel pump prices effective from 09th February, 2025",
      },
      {
        url: "https://www.rura.rw/fileadmin/user_upload/RURA/Announcements/Fuel_Pump_prices_from_October_2024.pdf",
        title: "Applicable Fuel pump prices effective from 08th October, 2024",
      },
      {
        url: "https://www.rura.rw/fileadmin/user_upload/RURA/Documents/Tariffs/Board_Decision_on_Electricity_End_User_Tariffs_in_Rwanda.pdf",
        title: "Public Notice on Electricity End User Tariff",
      },
      {
        url: "https://evil.example/fake_fuel_pump_prices.pdf",
        title: "Fuel pump prices",
      },
      {
        url: "https://www.rura.rw/fileadmin/user_upload/RURA/Documents/Tariffs/Board_Decision_Reviewing_the_Fare_for_Motocycle_Public_Transport_Services_in_Rwanda__2_.pdf",
        title: "Fare for motorcycle public transport",
      },
      {
        url: "https://www.rura.rw/fileadmin/user_upload/RURA/Documents/Tariffs/Communique_for_cooking_gaz_prices__Decenber_2021__1_.pdf",
        title: "Current Prices for Cooking Gas (LPG)",
      },
    ];
    expect(isFuelTariffLink(anchors[0])).toBe(true);
    expect(isFuelTariffLink(anchors[2])).toBe(false);
    const selected = selectFuelTariffLinks(anchors, pageUrl, 4);
    expect(selected).toHaveLength(3);
    expect(selected[0].url).toContain("Communique_for_Fuel_Pump_prices");
    expect(selected.some((link) => link.url.includes("evil.example"))).toBe(false);
    expect(selected.some((link) => link.url.includes("Electricity"))).toBe(false);
    expect(selected.some((link) => link.url.includes("Cooking_Gas") || link.url.includes("cooking_gaz"))).toBe(true);
  });
});
