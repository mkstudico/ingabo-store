import { describe, expect, it } from "vitest";
import {
  ADSTERRA_NATIVE_CONTAINER_ID,
  ADSTERRA_SCRIPTS,
  ambientAdForWidth,
} from "@/lib/ads";
import { parseAdCspHosts } from "@/lib/security";

describe("ad inventory helpers", () => {
  it("uses one phone-first or desktop-first ambient format by viewport width", () => {
    expect(ambientAdForWidth(320)).toBe("socialBar");
    expect(ambientAdForWidth(767)).toBe("socialBar");
    expect(ambientAdForWidth(768)).toBe("popunder");
    expect(ambientAdForWidth(1440)).toBe("popunder");
  });

  it("keeps the supplied Adsterra unit URLs and native container intact", () => {
    expect(ADSTERRA_SCRIPTS.socialBar).toBe("https://bauval.org/14/1101c8d2c7f81d266bd2fddf7b4d07f7");
    expect(ADSTERRA_SCRIPTS.popunder).toBe("https://abscloud.org/1/26a2b67e2ac619154f0a8b02e4f2c9c3");
    expect(ADSTERRA_SCRIPTS.nativeBanner).toBe("https://bauval.org/21/06dcec02f4f9d4421b31e09f31d17fb3");
    expect(ADSTERRA_NATIVE_CONTAINER_ID).toBe("container-06dcec02f4f9d4421b31e09f31d17fb3");
  });

  it("parses extra ad CSP hosts strictly, accepting commas or whitespace", () => {
    expect(parseAdCspHosts("https://cdn.example.com,https://*.ads.example.com https://cdn.example.com")).toEqual([
      "https://cdn.example.com",
      "https://*.ads.example.com",
    ]);
    expect(parseAdCspHosts("javascript:alert(1), http://insecure.example.com, not a host")).toEqual([]);
    expect(parseAdCspHosts(undefined)).toEqual([]);
  });
});
