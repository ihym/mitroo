import type { GemiCompany, GemiCompanySearch } from "@mitroo/sources/gemi";
import { SourceHttpError } from "@mitroo/sources/http";
import { describe, expect, it } from "vite-plus/test";
import { describeSearch, findCompanies } from "./search";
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
      withSignal() {
        return this;
      },
      gemiWait: (usual: number) => usual,
      gemiAnswered() {},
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
    expect(matches[0]?.detail).toBe("διακριτικός τίτλος Σκρουτζ");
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
      withSignal() {
        return this;
      },
      gemiWait: (usual: number) => usual,
      gemiAnswered() {},
    } as unknown as Sources;

    const { matches } = await findCompanies(sources, "σκρουτζ");

    expect(matches).toEqual([
      expect.objectContaining({ afm: "099000004", detail: "παρόμοια γραφή" }),
    ]);
  });

  it("searches KIMDIS instead when GEMI fails, and says why", async () => {
    const sources = {
      gemi: {
        async searchCompanies() {
          throw new SourceHttpError("GEMI", 500, "https://gemi.example", "");
        },
      },
      kimdis: {
        async searchContracts() {
          return {
            content: [
              {
                contractingDataDetails: {
                  contractingMembersDataList: [
                    // A company's real tax ID: KIMDIS matches must be valid.
                    { vatNumber: "800863970", name: "ΣΚΡΟΥΤΖ Α.Ε." },
                  ],
                },
              },
            ],
          };
        },
      },
      withSignal() {
        return this;
      },
      gemiWait: (usual: number) => usual,
      gemiAnswered() {},
    } as unknown as Sources;

    const search = await findCompanies(sources, "σκρουτζ");

    expect(search).toMatchObject({
      source: "kimdis",
      gemiError: "GEMI answered HTTP 500",
      matches: [{ afm: "800863970" }],
    });
    expect(describeSearch(search)).toContain(
      "KIMDIS contractors, since GEMI answered HTTP 500",
    );
  });

  it("matches names across Greek, Latin and Greeklish spellings", async () => {
    const results = [
      // A sole trader whose trading name shares a word, and a near miss.
      {
        ...company(1, "099000004", "ΔΟΚΙΜΑΣΤΙΚΟΣ ΕΜΠΟΡΟΣ"),
        coTitlesEl: ["TRIA"],
      },
      company(2, "099000002", "Τriple A Construction Ι.Κ.Ε."),
      company(3, "099000003", "ΤΡΙΑ CON ΜΟΝΟΠΡΟΣΩΠΗ Ι.Κ.Ε."),
      company(5, "099000005", "NICON ΤΕΧΝΙΚΗ Ε.Π.Ε."),
      // The Greek word written in Latin letters that look Greek.
      company(6, "099000006", "ICON TEXNIKH Μ.ΕΠΕ"),
    ];
    const sources = {
      gemi: {
        async searchCompanies() {
          return {
            searchMetadata: { totalCount: 5, resultsOffset: 0, resultsSize: 5 },
            searchResults: results,
          };
        },
      },
      gemiWait: (usual: number) => usual,
      gemiAnswered() {},
    } as unknown as Sources;

    const tria = await findCompanies(sources, "tria con");
    const icon = await findCompanies(sources, "icon techniki");

    expect(tria.matches.map((match) => match.afm)).toEqual(["099000003"]);
    expect(icon.matches.map((match) => match.afm)).toEqual([
      "099000006",
      "099000005",
    ]);
  });
});
