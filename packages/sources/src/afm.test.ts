import { describe, expect, it } from "vite-plus/test";
import { isFillerAfm, normalizeAfm } from "./afm";

describe("normalizeAfm", () => {
  it("accepts a tax ID whose check digit matches", () => {
    expect(normalizeAfm("800863970")).toBe("800863970");
  });

  it("restores leading zeros and drops a VAT prefix", () => {
    expect(normalizeAfm("94019245")).toBe("094019245");
    expect(normalizeAfm("EL 094019245")).toBe("094019245");
  });

  it("rejects typos, letters and fillers", () => {
    expect(normalizeAfm("800863971")).toBeNull();
    expect(normalizeAfm("80086397O")).toBeNull();
    expect(normalizeAfm("000000000")).toBeNull();
    expect(normalizeAfm("099999999")).toBeNull();
    expect(isFillerAfm("99999999")).toBe(true);
    expect(isFillerAfm("094019245")).toBe(false);
  });
});
