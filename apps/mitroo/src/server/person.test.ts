import type { GemiCompany, GemiCompanySearch } from "@mitroo/sources/gemi";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { GEMI_KEY_URL } from "../shared/gemi-key";
import { decodeLookup, encodeLookup, entriesOf } from "./people-lookup";
import { describePerson, findPerson } from "./person";
import type { Sources } from "./sources";
import { decodeSurnames, encodeSurnames } from "./surnames";

const TODAY = "2026-12-28";
const NAME = "Γεώργιος Δοκιμαστικός";

type Person = NonNullable<GemiCompany["persons"]>[number];

function person(personName: string | null, more: Partial<Person> = {}): Person {
  return { personName, businessName: null, role: "Διαχειριστής", ...more };
}

function company(number: number, ...persons: Person[]): GemiCompany {
  return {
    arGemi: number * 1000,
    coNameEl: `ΕΤΑΙΡΕΙΑ ${number}`,
    afm: "099900016",
    persons,
  };
}

/** GEMI with these companies; the lookup knows them all. */
function setUp(
  companies: GemiCompany[],
  gemi: {
    getCompany?: (arGemi: number) => Promise<GemiCompany | null>;
    searchCompanies?: (search: GemiCompanySearch) => Promise<unknown>;
  } | null = {},
) {
  const lookup = decodeLookup(
    encodeLookup(
      {
        next: 0,
        total: companies.length,
        startedAt: "2026-12-20T00:00:00.000Z",
        completeAsOf: "2026-12-20T00:00:00.000Z",
      },
      entriesOf(companies),
    ),
  );
  const getCompany = vi.fn(
    gemi?.getCompany ??
      (async (arGemi: number) =>
        companies.find((c) => c.arGemi === arGemi) ?? null),
  );
  const sources = {
    gemi: gemi && {
      searchCompanies: async () => traders(),
      ...gemi,
      getCompany,
    },
    gemiWait: (usual: number) => usual,
    gemiAnswered() {},
  } as unknown as Sources;
  return {
    getCompany,
    find: (name = NAME, load = async () => lookup) =>
      findPerson(sources, { lookup: load, surnames }, name, TODAY),
  };
}

const surnames = async () =>
  decodeSurnames(encodeSurnames(["ΔΟΚΙΜΑΣΤΙΚΟΣ", "ΠΑΡΑΔΕΙΓΜΑΤΙΔΗΣ"]));

function traders(...searchResults: unknown[]) {
  return {
    searchMetadata: { totalCount: searchResults.length },
    searchResults,
  };
}

const trader = (number: number, coNameEl: string) => ({
  arGemi: number,
  coNameEl,
  afm: `09990001${number}`,
  isBranch: false,
});

afterEach(() => {
  vi.useRealTimers();
});

describe("directors, managers and partners", () => {
  it("lists only companies whose GEMI record names the person", async () => {
    const both = company(1, person("ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ"));
    const { find, getCompany } = setUp([both], {
      // GEMI changed since the lookup was made.
      getCompany: async () => company(1, person("ΔΟΚΙΜΑΣΤΙΚΟΣ ΠΕΤΡΟΣ")),
    });
    const search = await find();
    expect(getCompany).toHaveBeenCalledWith(1000);
    expect(search.roles).toMatchObject({
      status: "ok",
      possible: 1,
      checked: 1,
      matches: [],
    });
    expect(describePerson(search)).toContain("None found.");
  });

  it("joins a name's current roles, past ones aside, current first", async () => {
    const { roles } = await setUp([
      company(
        1,
        person("ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ", { dtTo: "2020-01-31T00:00:00" }),
      ),
      company(
        2,
        person("ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ", { role: "Μέλος", dtTo: "2015-01-01" }),
        person("ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ", { dtFrom: "2020-05-01" }),
        person("ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ", {
          role: "Εταίρος",
          dtFrom: "2019-02-01",
          percentage: "60%",
        }),
        person("ΔΟΚΙΜΑΣΤΙΚΗ ΜΑΡΙΑ"),
      ),
    ]).find();
    expect(roles).toMatchObject({
      matches: [
        {
          roles: ["Διαχειριστής", "Εταίρος"],
          since: "2019-02-01",
          until: null,
          current: true,
          share: "60%",
          company: { name: "ΕΤΑΙΡΕΙΑ 2" },
        },
        {
          until: "2020-01-31",
          current: false,
          company: { name: "ΕΤΑΙΡΕΙΑ 1" },
        },
      ],
    });
  });

  it("says how many companies are left when time is up", async () => {
    vi.useFakeTimers();
    const companies = Array.from({ length: 12 }, (_, n) =>
      company(n + 1, person("ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ")),
    );
    let answers = 0;
    const { find, getCompany } = setUp(companies, {
      getCompany: (arGemi) =>
        ++answers > 8
          ? new Promise(() => {})
          : Promise.resolve(companies.find((c) => c.arGemi === arGemi)!),
    });
    const finding = find();
    await vi.advanceTimersByTimeAsync(40_000);
    const search = await finding;
    expect(search.roles).toMatchObject({ possible: 12, checked: 8 });
    expect(describePerson(search)).toContain("8 of the 12 companies");
    expect(getCompany).toHaveBeenCalledTimes(12);
  });

  it("stops at 50 entries and asks for a fuller name", async () => {
    const { find, getCompany } = setUp(
      Array.from({ length: 80 }, (_, n) =>
        company(n + 1, person("ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ")),
      ),
    );
    const search = await find();
    expect(search.roles).toMatchObject({ full: true, possible: 80 });
    expect(describePerson(search)).toContain("Only the first 50 entries");
    expect(getCompany.mock.calls.length).toBeLessThan(60);
  });

  it("keeps those whose father has the name last, and out of the 50", async () => {
    const search = await setUp([
      ...Array.from({ length: 60 }, (_, n) =>
        company(n + 2, person("ΔΟΚΙΜΑΣΤΙΚΟΣ ΑΝΔΡΕΑΣ ΓΕΩΡΓΙΟΣ")),
      ),
      company(1, person("ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ ΠΕΤΡΟΣ")),
    ]).find();
    expect(search.roles).toMatchObject({ full: false, checked: 61 });
    const [own, others] = describePerson(search).split(
      "Only the father's name fits",
    );
    expect(own).toContain("ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ ΠΕΤΡΟΣ");
    expect(own).not.toContain("ΑΝΔΡΕΑΣ");
    expect(others).toContain("ΔΟΚΙΜΑΣΤΙΚΟΣ ΑΝΔΡΕΑΣ ΓΕΩΡΓΙΟΣ");
  });

  it("never takes a failure for nobody by that name", async () => {
    const companies = Array.from({ length: 9 }, (_, n) =>
      company(n + 1, person("ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ")),
    );
    const broken = setUp(companies, {
      getCompany: async () => {
        throw new Error("GEMI is down");
      },
    });
    const offline = async () => {
      throw new Error("GitHub is down");
    };
    for (const [search, reason] of [
      [await broken.find(), "GEMI is down"],
      [await setUp(companies).find(NAME, offline), "GitHub is down"],
      [await setUp(companies, null).find(), GEMI_KEY_URL],
      [await setUp(companies).find("Δοκιμαστικός"), "both whole"],
    ] as const) {
      const [roles] = describePerson(search).split("Sole traders");
      expect(roles).toContain("Not searched");
      expect(roles).toContain(reason);
      expect(roles).not.toContain("None found");
    }
    // Four at a time, so a few are under way when the third one fails.
    expect(broken.getCompany.mock.calls.length).toBeLessThan(9);
  });
});

describe("sole traders", () => {
  it("asks GEMI in both word orders, keeping whole names", async () => {
    const asked: (string | undefined)[] = [];
    const search = await setUp([], {
      searchCompanies: async ({ name, legalTypes }) => {
        asked.push(name);
        expect(legalTypes).toEqual([16]);
        return traders(
          trader(1, "ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ"),
          // GEMI's search is loose.
          trader(2, "ΔΟΚΙΜΑΣΤΙΚΟΣ ΠΕΤΡΟΣ"),
        );
      },
    }).find();
    expect(asked).toEqual([NAME, "Δοκιμαστικός Γεώργιος"]);
    expect(search.soleTraders).toMatchObject({
      status: "ok",
      matches: [{ name: "ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ" }],
      more: false,
    });
  });

  it("says when GEMI failed or holds more than it sent", async () => {
    const failed = await setUp([], {
      searchCompanies: async () => {
        throw new Error("GEMI is down");
      },
    }).find();
    expect(describePerson(failed)).toContain("Not searched: GEMI is down");
    const more = await setUp([], {
      searchCompanies: async () => ({
        ...traders(trader(1, "ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ")),
        searchMetadata: { totalCount: 300 },
      }),
    }).find();
    expect(describePerson(more)).toContain("There are more");
  });
});

describe("a misspelled surname", () => {
  const TYPO = "Δοκιμαστκός Γεώργιος";

  it("comes back with the closest name to search next", async () => {
    const search = await setUp([]).find(TYPO);
    expect(search.suggestions).toEqual(["ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ"]);
    const text = describePerson(search);
    expect(text).toContain("ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ");
    expect(text).toContain("Call find_person with the first one now");
    expect(text).toContain(`nothing was found for "${TYPO}"`);
  });

  it("suggests nothing while companies are left to check", async () => {
    vi.useFakeTimers();
    const companies = [1, 2].map((n) =>
      company(n, person("ΔΟΚΙΜΑΣΤΚΟΣ ΓΕΩΡΓΙΟΣ")),
    );
    const { find } = setUp(companies, {
      getCompany: (arGemi) =>
        arGemi === 1000 ? Promise.resolve(null) : new Promise(() => {}),
    });
    const finding = find(TYPO);
    await vi.advanceTimersByTimeAsync(40_000);
    const search = await finding;
    expect(search.roles).toMatchObject({ possible: 2, checked: 1 });
    expect(search.suggestions).toEqual([]);
    const text = describePerson(search);
    expect(text).toContain("None found so far.");
    expect(text).not.toContain("Closest names");
  });

  it("suggests nothing for someone found, or a surname GEMI has", async () => {
    const rare = [company(1, person("ΔΟΚΙΜΑΣΤΚΟΣ ΓΕΩΡΓΙΟΣ"))];
    expect((await setUp(rare).find(TYPO)).suggestions).toEqual([]);
    const known = await setUp([]).find();
    expect(known.suggestions).toEqual([]);
    expect(describePerson(known)).toContain("another spelling is likely");
  });

  it("does not take a failed search for a misspelling", async () => {
    const failed = await setUp([], {
      searchCompanies: async () => {
        throw new Error("GEMI is down");
      },
    }).find(TYPO);
    expect(failed.suggestions).toEqual([]);
    expect(describePerson(failed)).not.toContain("spelling");
  });
});
