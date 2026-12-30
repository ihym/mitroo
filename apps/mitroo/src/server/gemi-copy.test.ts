import type { GemiCompany } from "@mitroo/sources/gemi";
import { describe, expect, it, vi } from "vite-plus/test";
import { trackLookup } from "./cache";
import { copyGemi } from "./copy-gemi";
import { createCopiedGemi } from "./gemi-copy";
import { openDatabaseFile } from "./gemi-db";
import type { Register } from "./register-pages";

function company(
  number: number,
  coNameEl: string,
  more: Partial<GemiCompany> = {},
): GemiCompany {
  return {
    arGemi: number * 1000,
    coNameEl,
    afm: `0999${String(number).padStart(5, "0")}`,
    legalType: { id: 1, descr: "ΑΕ" },
    ...more,
  };
}

const named = (...names: string[]) => ({
  persons: names.map((personName) => ({ personName, businessName: null })),
});

/** GEMI holding these companies, a few to a page. */
function register(companies: GemiCompany[], pageSize = 3): Register {
  return {
    listMetadata: async () => [{ id: 1, descr: "ΑΕ" }],
    scanCompanies: async ({ offset = 0 }) => {
      const page = companies.slice(offset, offset + pageSize);
      return { companies: page, count: page.length, total: companies.length };
    },
  };
}

const START = Date.UTC(2026, 11, 1);

async function copyOf(companies: GemiCompany[], pages = Infinity) {
  const db = openDatabaseFile(":memory:");
  let clock = START;
  const copy = async (held: GemiCompany[], count = Infinity) => {
    let changed = 0;
    const progress = await copyGemi({
      db,
      gemi: register(held),
      pages: count,
      sleep: async () => {},
      now: () => clock,
      onPage: (_, changes) => (changed += changes),
    });
    return { ...progress, changed };
  };
  const first = await copy(companies, pages);
  return { db, first, copy, setClock: (to: number) => (clock = to) };
}

const COMPANIES = [
  company(1, "ΔΟΚΙΜΗ ΕΝΑ Α.Ε.", {
    coTitlesEl: ["ΤΡΙΑ ΚΟΝ"],
    ...named("ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ"),
  }),
  company(2, "ΠΑΡΑΔΕΙΓΜΑ ΤΕΧΝΙΚΗ", named("ΔΟΚΙΜΑΣΤΙΚΟΥ ΜΑΡΙΑ")),
  company(3, "ΠΑΡΑΔΕΙΓΜΑ", { legalType: { id: 16, descr: "ΑΤΟΜΙΚΗ" } }),
  company(4, "ΑΛΛΗ ΕΤΑΙΡΕΙΑ ΔΟΚΙΜΗ", named("ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ ΠΕΤΡΟΣ")),
];

const names = (result: { searchResults: GemiCompany[] }) =>
  result.searchResults.map(({ coNameEl }) => coNameEl);

describe("the copy of GEMI", () => {
  it("gives back whole records, by tax ID and by GEMI number", async () => {
    const { db } = await copyOf(COMPANIES);
    const gemi = createCopiedGemi({ db });
    const { searchResults } = await gemi.searchCompanies({ afm: "099900001" });
    expect(searchResults).toEqual([COMPANIES[0]]);
    expect(await gemi.getCompany(2000)).toEqual(COMPANIES[1]);
    expect(await gemi.getCompany(9000)).toBeNull();
  });

  it("finds names as people type them, the whole name first", async () => {
    const { db } = await copyOf(COMPANIES);
    const gemi = createCopiedGemi({ db });
    const search = async (name: string) =>
      names(await gemi.searchCompanies({ name }));
    expect(await search("παράδειγμα")).toEqual([
      "ΠΑΡΑΔΕΙΓΜΑ",
      "ΠΑΡΑΔΕΙΓΜΑ ΤΕΧΝΙΚΗ",
    ]);
    expect(await search("paradigma texn")).toEqual(["ΠΑΡΑΔΕΙΓΜΑ ΤΕΧΝΙΚΗ"]);
    expect(await search("triakon")).toEqual(["ΔΟΚΙΜΗ ΕΝΑ Α.Ε."]);
    expect(await search("δοκιμη εταιρεια")).toEqual(["ΑΛΛΗ ΕΤΑΙΡΕΙΑ ΔΟΚΙΜΗ"]);
    // Search syntax in a name is only text.
    expect(await search('" OR *')).toEqual([]);
    expect(
      names(
        await gemi.searchCompanies({ name: "παραδειγμα", legalTypes: [16] }),
      ),
    ).toEqual(["ΠΑΡΑΔΕΙΓΜΑ"]);
  });

  it("finds a company by its initials among many that sound like it", async () => {
    const { db } = await copyOf([
      ...Array.from({ length: 250 }, (_, i) =>
        company(i + 1, `Δ.Η. ΔΟΚΙΜΗ ${i}`),
      ),
      company(900, "ΔΟΚΙΜΑΣΤΙΚΗ ΕΠΙΧΕΙΡΗΣΗ", {
        coTitlesEl: ["Δ.Ε.Η. Α.Ε. ή Δ.Ε.Η."],
      }),
      company(901, "Κ.Δ.ΠΑΡΑΔΕΙΓΜΑ"),
    ]);
    const gemi = createCopiedGemi({ db });
    for (const name of ["ΔΕΗ", "Δ.Ε.Η.", "δεη αε"]) {
      const found = names(await gemi.searchCompanies({ name }));
      expect(found).toContain("ΔΟΚΙΜΑΣΤΙΚΗ ΕΠΙΧΕΙΡΗΣΗ");
    }
    for (const name of ["κδ παράδειγμα", "δ παράδειγμα"]) {
      const found = names(await gemi.searchCompanies({ name }));
      expect(found).toEqual(["Κ.Δ.ΠΑΡΑΔΕΙΓΜΑ"]);
    }
  });

  it("lists the companies that may name a person, newest first", async () => {
    const { db } = await copyOf([
      ...COMPANIES,
      { ...COMPANIES[3]!, arGemi: 4001, isBranch: true },
    ]);
    const people = await createCopiedGemi({ db }).peopleLookup();
    expect(await people.candidates("Γεώργιος Δοκιμαστικός")).toEqual([
      4000, 1000,
    ]);
    expect(await people.candidates("Δοκιμαστικός Ανδρέας")).toEqual([]);
  });

  it("never takes an unfinished copy for an empty register", async () => {
    const { db, first } = await copyOf(COMPANIES, 1);
    expect(first.completeAt).toBeNull();
    const gemi = createCopiedGemi({ db });
    expect(await gemi.getCompany(1000)).not.toBeNull();
    const unfinished = "still being made (75% read)";
    for (const ask of [
      () => gemi.getCompany(4000),
      () => gemi.searchCompanies({ afm: "099900004" }),
      () => gemi.searchCompanies({ name: "παραδειγμα" }),
      () => gemi.peopleLookup(),
    ]) {
      await expect(ask()).rejects.toThrow(unfinished);
    }
  });

  it("goes on where it stopped, then writes only what changed", async () => {
    const { db, copy } = await copyOf(COMPANIES, 1);
    expect(await copy(COMPANIES)).toMatchObject({ next: 0, changed: 1 });
    expect(await copy(COMPANIES)).toMatchObject({ changed: 0 });

    const renamed = company(2, "ΝΕΟ ΟΝΟΜΑ", named("ΔΟΚΙΜΑΣΤΙΚΟΣ ΝΙΚΟΣ"));
    const later = [COMPANIES[0]!, renamed, COMPANIES[3]!];
    expect(await copy(later)).toMatchObject({ changed: 2 });
    const gemi = createCopiedGemi({ db });
    expect(names(await gemi.searchCompanies({ name: "νεο ονομα" }))).toEqual([
      "ΝΕΟ ΟΝΟΜΑ",
    ]);
    // The old name, its old people and the company that left are gone.
    expect(names(await gemi.searchCompanies({ name: "παραδειγμα" }))).toEqual(
      [],
    );
    const people = await gemi.peopleLookup();
    expect(await people.candidates("Δοκιμαστικού Μαρία")).toEqual([]);
    expect(await people.candidates("Δοκιμαστικός Νίκος")).toEqual([2000]);
  });

  it("says when the records it used were read", async () => {
    const { db, copy, setClock } = await copyOf(COMPANIES);
    const gemi = createCopiedGemi({ db });
    const asOf = async (arGemi: number) =>
      (await trackLookup(false, () => gemi.getCompany(arGemi))).asOf.getTime();
    setClock(START + 1000);
    await copy(COMPANIES, 1);
    expect(await asOf(1000)).toBe(START + 1000);
    // Only the first page was read again, and the newest companies.
    const { header } = await gemi.peopleLookup();
    expect(header.startedAt).toBe(new Date(START).toISOString());
  });
});

describe("filing lists", () => {
  it("come from GEMI once, then from the copy", async () => {
    const { db } = await copyOf(COMPANIES);
    let now = START;
    const filings = { decision: [{ kak: "1" }], publication: [{ url: "u" }] };
    const getCompanyDocuments = vi.fn(async () => filings);
    const gemi = createCopiedGemi({
      db,
      live: { getCompanyDocuments },
      now: () => now,
    });
    await gemi.getCompanyDocuments(1000);
    expect(await gemi.getCompanyDocuments(1000)).toEqual(filings);
    expect(getCompanyDocuments).toHaveBeenCalledTimes(1);

    // Old ones are asked for again, and stand in when GEMI fails.
    now += 8 * 24 * 60 * 60_000;
    getCompanyDocuments.mockRejectedValueOnce(new Error("GEMI is down"));
    expect(await gemi.getCompanyDocuments(1000)).toEqual(filings);
    expect(getCompanyDocuments).toHaveBeenCalledTimes(2);
  });

  it("fail out loud without GEMI", async () => {
    const { db } = await copyOf(COMPANIES);
    const gemi = createCopiedGemi({ db });
    await expect(gemi.getCompanyDocuments(1000)).rejects.toThrow("GEMI key");
  });
});
