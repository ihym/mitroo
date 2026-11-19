import type { GemiCompany, GemiCompanySearch } from "@mitroo/sources/gemi";
import { describe, expect, it } from "vitest";
import { findCompanies } from "./search";
import type { Sources } from "./sources";

function company(arGemi: number, afm: string, coNameEl: string): GemiCompany {
  return { arGemi, afm, coNameEl, isBranch: false };
}

describe("findCompanies in GEMI", () => {
  it("ranks GEMI's fuzzy matches by how closely the name matches", async () => {
    const searches: GemiCompanySearch[] = [];
    const sources = {
      gemi: {
        async searchCompanies(search: GemiCompanySearch) {
          searches.push(search);
          // GEMI's order: by GEMI number, near misses first.
          const searchResults = [
            company(1, "099000004", "Σ.ΚΡΟΜΜΥΔΑΣ ΚΑΙ ΣΙΑ ΕΕ"),
            company(2, "099000002", "ΔΟΚΙΜΗ ΣΚΡΟΥΤΖ ΥΠΗΡΕΣΙΕΣ ΑΕ"),
            // Latin K, P, O, Y and T among the Greek, as the register has it.
            company(6, "099000006", "ΣKPOYTZ ΥΠΗΡΕΣΙΕΣ ΔΙΑΝΟΜΗΣ"),
            company(3, "099000003", "ΣΚΡΟΥΤΖ ΑΝΩΝΥΜΗ ΕΤΑΙΡΕΙΑ"),
            {
              ...company(4, "099000003", "ΣΚΡΟΥΤΖ (Υποκατάστημα)"),
              isBranch: true,
            },
            {
              ...company(5, "099000005", "ΔΟΚΙΜΑΣΤΙΚΗ ΙΚΕ"),
              coTitlesEl: ["Σκρουτζ"],
            },
          ];
          return {
            searchMetadata: { totalCount: 6, resultsOffset: 0, resultsSize: 6 },
            searchResults,
          };
        },
      },
    } as unknown as Sources;

    const { matches } = await findCompanies(sources, "σκρουτζ");

    expect(searches).toEqual([{ name: "σκρουτζ" }]);
    // The near miss (Σ.ΚΡΟΜΜΥΔΑΣ) is dropped, since others contain the name.
    expect(matches.map((match) => match.afm)).toEqual([
      "099000005",
      "099000006",
      "099000003",
      "099000002",
    ]);
    expect(matches[0]?.detail).toBe("trades as Σκρουτζ");
  });

  it("keeps similar spellings when no name contains the query", async () => {
    const sources = {
      gemi: {
        async searchCompanies() {
          return {
            searchMetadata: { totalCount: 1, resultsOffset: 0, resultsSize: 1 },
            searchResults: [company(1, "099000004", "Σ.ΚΡΟΜΜΥΔΑΣ ΚΑΙ ΣΙΑ ΕΕ")],
          };
        },
      },
    } as unknown as Sources;

    const { matches } = await findCompanies(sources, "σκρουτζ");

    expect(matches).toEqual([
      expect.objectContaining({ afm: "099000004", detail: "similar spelling" }),
    ]);
  });
});
