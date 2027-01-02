import type { GemiCompany, GemiCompanySearch } from "@mitroo/sources/gemi";
import { SourceHttpError } from "@mitroo/sources/http";
import { describe, expect, it, vi } from "vite-plus/test";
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

  /** GEMI answering any name with these companies. */
  const answering = (searchResults: GemiCompany[]) =>
    ({
      gemi: {
        async searchCompanies() {
          const count = searchResults.length;
          return {
            searchMetadata: {
              totalCount: count,
              resultsOffset: 0,
              resultsSize: count,
            },
            searchResults,
          };
        },
      },
      gemiWait: (usual: number) => usual,
      gemiAnswered() {},
    }) as unknown as Sources;

  it("finds initials, ahead of names that only sound like them", async () => {
    const sources = answering([
      company(1, "099000001", "Δ.Η. ΔΟΚΙΜΗ ΕΕ"),
      { ...company(2, "099000002", "ΔΟΚΙΜΗ ΕΝΑ"), coTitlesEl: ["D.I."] },
      company(3, "099000003", "ΔΕΙΜΟΣ ΔΟΚΙΜΗ ΙΚΕ"),
      {
        ...company(4, "099000004", "ΔΟΚΙΜΑΣΤΙΚΗ ΕΠΙΧΕΙΡΗΣΗ"),
        coTitlesEl: ["Δ.Ε.Η. Α.Ε. ή Δ.Ε.Η."],
      },
      {
        ...company(5, "099000005", "ΔΟΚΙΜΑΣΤΙΚΗ ΥΔΡΕΥΣΗ"),
        coTitlesEl: ["Ε.ΥΔ.Α.Π. Α.Ε. ή Ε.ΥΔ.Α.Π."],
      },
    ]);
    const first = async (name: string) =>
      (await findCompanies(sources, name)).matches[0]?.afm;

    expect(await first("ΔΕΗ")).toBe("099000004");
    expect(await first("δ.ε.η.")).toBe("099000004");
    expect(await first("ευδαπ")).toBe("099000005");
  });

  it.each([
    ["ΔΟΚΙΜΗ ΚΑΤΑΣΚΕΥΗ", "dokimi kataskevi", "dokimh kataskeyh"],
    ["ΔΟΚΙΜΗ ΑΥΤΟΚΙΝΗΤΩΝ", "dokimi aftokiniton", "dokimh aytokinhtwn"],
    ["ΕΜΠΟΡΙΚΗ ΤΕΧΝΙΚΗ", "eboriki tehniki", "emporikh texnikh"],
    ["ΝΤΟΠΙΑ ΔΟΚΙΜΗ", "dopia dokimi", "ntopia dokimh"],
    ["ΕΛΕΓΧΟΣ ΔΟΚΙΜΗΣ", "elenchos dokimis", "elegxos dokimhs"],
    [
      "ΘΗΡΑΙΚΗ ΔΟΚΙΜΗ ΠΑΓΚΟΣ",
      "thiraiki dokimi pagos",
      "thhraikh dokimh pagkos",
    ],
  ])("finds %s by sound and by look", async (name, bySound, byLook) => {
    const sources = answering([company(1, "099000001", name)]);
    for (const query of [bySound, byLook]) {
      const { matches } = await findCompanies(sources, query);
      // Not merely similar, which is said of any name GEMI returns.
      expect(matches[0]?.detail).toBeNull();
    }
  });

  it("puts active companies first and sole traders last", async () => {
    const active = { status: { id: 3, descr: "Ενεργή" } };
    const sources = answering([
      {
        ...company(1, "099000001", "ΔΟΚΙΜΑΣΤΙΚΟΣ ΕΝΑ"),
        ...active,
        coTitlesEl: ["ΔΟΚΙΜΗ"],
        legalType: { id: 16, descr: "ΑΤΟΜΙΚΗ" },
      },
      {
        ...company(2, "099000002", "ΔΟΚΙΜΗ"),
        status: { id: 4, descr: "Διαγραφή" },
      },
      { ...company(3, "099000003", "ΔΟΚΙΜΗ"), ...active },
    ]);

    const { matches } = await findCompanies(sources, "δοκιμή");

    expect(matches.map((match) => match.afm)).toEqual([
      "099000003",
      "099000001",
      "099000002",
    ]);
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

  it("says when GEMI may have left out longer names", async () => {
    const found = answering([company(1, "099000001", "ΔΟΚΙΜΗ ΑΕ")]);
    const live = {
      ...found,
      gemi: { ...found.gemi, comparesWholeNames: true },
    } as Sources;
    const ask = async (sources: Sources, name: string) =>
      describeSearch(await findCompanies(sources, name));

    expect(await ask(live, "δοκιμή")).toContain("more words of its name");
    // A copy finds any word, and a tax ID needs no name.
    expect(await ask(found, "δοκιμή")).not.toContain("more words");
    expect(await ask(live, "800863970")).not.toContain("more words");
  });

  describe("with the names file", () => {
    const names = {
      search: async () => [
        company(1, "099000001", "ΔΟΚΙΜΗ ΤΕΧΝΟΛΟΓΙΕΣ ΑΕ"),
        company(2, "099000002", "ΔΟΚΙΜΗ ΕΝΕΡΓΕΙΑ ΑΕ"),
      ],
    };
    const trader = {
      ...company(3, "099000003", "ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ"),
      coTitlesEl: ["ΔΟΚΙΜΗ"],
    };

    it("adds the longer names GEMI leaves out", async () => {
      const live = answering([trader, company(1, "099000001", "ΔΟΚΙΜΗ ΝΕΑ")]);
      const sources = {
        ...live,
        gemi: { ...live.gemi, comparesWholeNames: true },
        companyNames: names,
      } as Sources;
      const search = await findCompanies(sources, "δοκιμή");

      expect(search.matches.map(({ name }) => name)).toEqual([
        "ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ",
        // GEMI's own record is the newer.
        "ΔΟΚΙΜΗ ΝΕΑ",
        "ΔΟΚΙΜΗ ΕΝΕΡΓΕΙΑ ΑΕ",
      ]);
      expect(describeSearch(search)).not.toContain("missing");
    });

    it("finds the words in any order", async () => {
      const noKey = { ...answering([]), gemi: null, companyNames: names };
      const search = await findCompanies(
        noKey as Sources,
        "τεχνολογίες δοκιμή",
      );
      expect(search.matches.map(({ name }) => name)).toEqual([
        "ΔΟΚΙΜΗ ΤΕΧΝΟΛΟΓΙΕΣ ΑΕ",
      ]);
    });

    it("says to search again while the file is being downloaded", async () => {
      const noKey = {
        gemi: null,
        kimdis: { searchContracts: async () => ({ content: [] }) },
        companyNames: { search: async () => "downloading" },
      } as unknown as Sources;
      const text = describeSearch(await findCompanies(noKey, "δοκιμή"));
      expect(text).toContain("Search again in a minute");
      expect(text).not.toContain("API key");
    });

    it("says when more match than it lists", async () => {
      const many = Array.from({ length: 30 }, (_, n) =>
        company(n, String(99000100 + n).padStart(9, "0"), `ΔΟΚΙΜΗ ${n}`),
      );
      const sources = {
        ...answering([]),
        companyNames: { search: async () => many },
      } as Sources;
      const search = await findCompanies(sources, "δοκιμή");
      expect(search.matches).toHaveLength(20);
      expect(describeSearch(search)).toContain("More companies match");
    });

    it("answers without GEMI, and says who is missing", async () => {
      const down = {
        ...answering([]),
        gemi: {
          async searchCompanies() {
            throw new SourceHttpError("GEMI", 500, "https://gemi.example", "");
          },
        },
        companyNames: names,
      } as unknown as Sources;
      const text = describeSearch(await findCompanies(down, "δοκιμή"));
      expect(text).toContain("ΔΟΚΙΜΗ ΕΝΕΡΓΕΙΑ ΑΕ");
      expect(text).toContain("since GEMI answered HTTP 500");

      const noKey = { ...down, gemi: null } as Sources;
      const without = await findCompanies(noKey, "δοκιμή");
      expect(without.matches).toHaveLength(2);
      expect(describeSearch(without)).toContain("needs a GEMI API key");
    });

    it("waits less for a GEMI that only adds to them", async () => {
      vi.useFakeTimers();
      try {
        const answered = vi.fn();
        const slow = {
          ...answering([]),
          gemi: { searchCompanies: () => new Promise(() => {}) },
          gemiAnswered: answered,
          companyNames: names,
        } as unknown as Sources;
        const search = findCompanies(slow, "δοκιμή");
        await vi.advanceTimersByTimeAsync(8_000);
        expect((await search).matches).toHaveLength(2);
        // Too soon to call GEMI down.
        expect(answered).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it("finds the company of a tax ID", async () => {
    const searches: GemiCompanySearch[] = [];
    const sources = {
      gemi: {
        async searchCompanies(search: GemiCompanySearch) {
          searches.push(search);
          return { searchResults: [company(1, "800863970", "ΔΟΚΙΜΗ ΑΕ")] };
        },
      },
      withSignal() {
        return this;
      },
      gemiWait: (usual: number) => usual,
      gemiAnswered() {},
    } as unknown as Sources;

    const { matches } = await findCompanies(sources, "EL 800863970");

    expect(searches).toEqual([{ afm: "800863970" }]);
    // Found by number, so not marked as a similar name.
    expect(matches).toEqual([
      { afm: "800863970", name: "ΔΟΚΙΜΗ ΑΕ", detail: null },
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
