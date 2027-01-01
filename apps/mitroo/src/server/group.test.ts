import type { GemiCompany } from "@mitroo/sources/gemi";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { CompanyGroup } from "../shared/group";
import { describeGroup, loadGroup, MAX_CHECKED } from "./group";
import { decodeLookup, encodeLookup, entriesOf } from "./people-lookup";
import type { Sources } from "./sources";

const TODAY = "2026-12-31";
const MARIA = "ΔΟΚΙΜΑΣΤΙΚΗ ΜΑΡΙΑ ΠΕΤΡΟΣ";
const NIKOS = "ΠΑΡΑΔΕΙΓΜΑΤΙΔΗΣ ΝΙΚΟΛΑΟΣ ΙΩΑΝΝΗΣ";

type Person = NonNullable<GemiCompany["persons"]>[number];

const person = (personName: string, more: Partial<Person> = {}): Person => ({
  personName,
  businessName: null,
  role: "Εταίρος",
  ...more,
});
const partner = (businessName: string, percentage?: string): Person => ({
  personName: null,
  businessName,
  role: "Εταίρος",
  percentage,
});

function company(
  number: number,
  persons: Person[],
  more: Partial<GemiCompany> = {},
): GemiCompany {
  return {
    arGemi: number * 1000,
    coNameEl: `ΕΤΑΙΡΕΙΑ ${number} Ε.Ε.`,
    afm: `09990${String(number).padStart(4, "0")}`,
    persons,
    ...more,
  };
}

/** GEMI with these companies; the first is the one asked about. */
function setUp(
  companies: GemiCompany[],
  getCompany = async (arGemi: number) =>
    companies.find((entry) => entry.arGemi === arGemi) ?? null,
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
  const asked = vi.fn(getCompany);
  const sources = {
    gemi: {
      searchCompanies: async ({ afm }: { afm: string }) => ({
        searchResults: companies.filter((entry) => entry.afm === afm),
      }),
      getCompany: asked,
    },
    gemiWait: (usual: number) => usual,
    gemiAnswered() {},
  } as unknown as Sources;
  const { afm } = companies[0]!;
  const load = () => loadGroup(sources, async () => lookup, afm!, TODAY);
  return {
    asked,
    load,
    find: async () => {
      const result = await load();
      if (result.status !== "found") throw new Error(result.status);
      return result;
    },
  };
}

const describeResult = (result: CompanyGroup["result"]) =>
  describeGroup({ view: "group", afm: "099900001", asOf: TODAY, result });

afterEach(() => {
  vi.useRealTimers();
});

describe("related companies", () => {
  it("tells companies with several names in common from those with one", async () => {
    const result = await setUp([
      company(1, [
        person(MARIA),
        person(NIKOS),
        partner("ΔΟΚΙΜΗ HOLDING B.V."),
      ]),
      company(2, [person(MARIA)]),
      company(3, [
        person(NIKOS, { percentage: "20%" }),
        person(MARIA, { percentage: "60%" }),
        partner("ΔΟΚΙΜΗ HOLDING BV", "20%"),
      ]),
      company(4, [person("ΑΛΛΟΣ ΚΑΠΟΙΟΣ")]),
    ]).find();
    expect(result.related).toMatchObject([
      {
        name: "ΕΤΑΙΡΕΙΑ 3 Ε.Ε.",
        close: true,
        shared: [
          { name: MARIA, share: "60%" },
          { name: NIKOS, share: "20%" },
          { name: "ΔΟΚΙΜΗ HOLDING B.V.", kind: "company", share: "20%" },
        ],
      },
      { name: "ΕΤΑΙΡΕΙΑ 2 Ε.Ε.", close: false, shared: [{ name: MARIA }] },
    ]);
    const text = describeResult(result);
    expect(text).toContain("GEMI does not record groups");
    expect(text).toContain("One name in common (1). It may be a namesake");
    expect(text).not.toContain("Checked only in part");
  });

  it("leaves out people who left either company", async () => {
    const left = { dtTo: "2020-01-31" };
    const { related, people } = await setUp([
      company(1, [person(MARIA), person(NIKOS, left)]),
      company(2, [person(NIKOS)]),
      company(3, [person(MARIA, left)]),
    ]).find();
    expect(people).toEqual([MARIA]);
    expect(related).toEqual([]);
  });

  it("does not take a father for the son of the same names", async () => {
    const { related } = await setUp([
      company(1, [person("ΔΟΚΙΜΑΣΤΙΚΟΣ ΝΙΚΟΛΑΟΣ ΠΕΤΡΟΣ")]),
      company(2, [person("ΔΟΚΙΜΑΣΤΙΚΟΣ ΠΕΤΡΟΣ ΝΙΚΟΛΑΟΣ")]),
    ]).find();
    expect(related).toEqual([]);
  });

  it("says when one company is a partner in the other", async () => {
    const { related } = await setUp([
      company(1, [person(MARIA)], { coNameEl: "ΑΛΦΑ ΔΟΚΙΜΗ Ε.Ε." }),
      // GEMI keeps the partner's legal form as it was when it was written.
      company(2, [
        person(MARIA, { role: "Διαχειριστής" }),
        partner("ΑΛΦΑ ΔΟΚΙΜΗ ΟΜΟΡΡΥΘΜΗ ΕΤΑΙΡΕΙΑ", "100%"),
      ]),
    ]).find();
    expect(related).toMatchObject([{ ownership: "owned-by-it", close: true }]);
  });

  it("asks GEMI first about the companies likely to share most", async () => {
    const { find, asked } = setUp([
      company(1, [person(MARIA), person(NIKOS)]),
      company(2, [person(MARIA), person(NIKOS)]),
      ...Array.from({ length: MAX_CHECKED + 5 }, (_, i) =>
        company(i + 3, [person(MARIA)]),
      ),
    ]);
    const result = await find();
    expect(asked.mock.calls[0]).toEqual([2000]);
    expect(result).toMatchObject({
      checked: MAX_CHECKED,
      possible: MAX_CHECKED + 6,
      full: true,
    });
    expect(describeResult(result)).toContain(
      "Do not give the count as complete",
    );
  });

  it("gives what it has when time is up, and says it is partial", async () => {
    vi.useFakeTimers();
    const near = company(3, [person(MARIA), person(NIKOS)]);
    const { load } = setUp(
      [
        company(1, [person(MARIA), person(NIKOS)]),
        near,
        company(2, [person(MARIA)]),
      ],
      (arGemi) =>
        arGemi === near.arGemi ? Promise.resolve(near) : new Promise(() => {}),
    );
    const loading = load();
    await vi.advanceTimersByTimeAsync(40_000);
    const result = await loading;
    expect(result).toMatchObject({
      status: "found",
      checked: 1,
      possible: 2,
      related: [{ name: near.coNameEl }],
    });
    expect(describeResult(result)).toContain("asking again in a minute");
  });

  it("does not take a failing GEMI for a company without relations", async () => {
    const result = await setUp(
      [company(1, [person(MARIA)]), company(2, [person(MARIA)])],
      () => Promise.reject(new Error("GEMI answered HTTP 503")),
    ).load();
    expect(result).toMatchObject({ status: "error" });
    expect(describeResult(result)).toContain("did not finish");
  });

  it("says when GEMI lists nobody to look for", async () => {
    const result = await setUp([company(1, [])]).load();
    expect(result).toMatchObject({ status: "no-people" });
    expect(describeResult(result)).toContain("find_person");
  });
});
