import type { GemiCompany } from "@mitroo/sources/gemi";
import { describe, expect, it } from "vite-plus/test";
import {
  describeCompanies,
  listCompanies,
  listLiveCompanies,
} from "./companies";
import { copyGemi } from "./copy-gemi";
import { createCopiedGemi } from "./gemi-copy";
import { createSchema, openDatabaseFile } from "./gemi-db";
import { datePrefixes } from "./gemi-filters";
import type { Gemi } from "./sources";

const LISTS: Record<string, Record<string, unknown>[]> = {
  prefectures: [
    { id: "51", descr: "ΧΙΟΥ" },
    { id: "5", descr: "ΑΤΤΙΚΗΣ" },
    { id: "20", descr: "ΗΡΑΚΛΕΙΟΥ" },
    { id: "21", descr: "ΛΑΣΙΘΙΟΥ" },
    // An old one, which no municipality is in.
    { id: "54", descr: "ΑΘΗΝΩΝ" },
    { id: "0", descr: "Inadequate Info" },
  ],
  municipalities: [
    { id: "0", descr: "Inadequate Info", prefectureId: "0" },
    { id: "1", descr: "ΧΙΟΥ / ΧΙΟΥ", prefectureId: "51" },
    { id: "2", descr: "ΟΙΝΟΥΣΣΩΝ / ΧΙΟΥ", prefectureId: "51" },
    { id: "3", descr: "ΑΘΗΝΑΙΩΝ / ΚΕΝΤΡΙΚΟΥ ΤΟΜΕΑ ΑΘΗΝΩΝ", prefectureId: "5" },
    { id: "4", descr: "ΒΙΑΝΝΟΥ / ΗΡΑΚΛΕΙΟΥ", prefectureId: "20" },
    { id: "6", descr: "ΣΗΤΕΙΑΣ / ΛΑΣΙΘΙΟΥ", prefectureId: "21" },
    { id: "7", descr: "ΗΡΑΚΛΕΙΑΣ / ΣΕΡΡΩΝ", prefectureId: "40" },
  ],
  legalTypes: [
    { id: 1, descr: "ΑΕ" },
    { id: 2, descr: "ΙΚΕ" },
  ],
  companyStatuses: [
    { id: 3, descr: "Ενεργή", isActive: true },
    { id: 17, descr: "Διαγραφή", isActive: false },
  ],
  activities: ["41000000", "41002000", "56110000"].map((id) => ({
    id,
    descr: id,
  })),
};

function company(
  number: number,
  municipality: number,
  activity: string,
  founded: string,
  more: Partial<GemiCompany> = {},
): GemiCompany {
  return {
    arGemi: number * 1000,
    coNameEl: `ΔΟΚΙΜΗ ${number}`,
    municipality: { id: municipality, descr: null },
    legalType: { id: 1, descr: "ΑΕ" },
    status: { id: 3, descr: "Ενεργή" },
    incorporationDate: founded,
    activities: [
      { activity: { id: activity }, type: "Κύρια" },
      { activity: { id: "56110000" }, type: "Δευτερεύουσα" },
    ],
    ...more,
  };
}

const COMPANIES = [
  company(1, 1, "41000000", "2024-12-31"),
  company(2, 1, "41002000", "2025-01-01"),
  company(3, 2, "41000000", "2026-03-05", {
    legalType: { id: 2, descr: "ΙΚΕ" },
  }),
  company(4, 1, "56110000", "2026-04-01"),
  company(5, 3, "41000000", "2026-05-01"),
  company(6, 1, "41000000", "2026-06-01", {
    status: { id: 17, descr: "Διαγραφή" },
  }),
  // Active, though its only main activity has an end date.
  company(7, 1, "41000000", "2026-07-01", {
    activities: [
      { activity: { id: "41000000" }, type: "Κύρια", dtTo: "2026-08-01" },
    ],
  }),
  { ...company(7, 1, "41000000", "2026-07-02"), arGemi: 7001, isBranch: true },
];

/** GEMI itself, which finds companies by any activity and sorts by date. */
const register = {
  listMetadata: async (list: string) => LISTS[list] as never,
  scanCompanies: async (search: Record<string, unknown>) => {
    const { activities, municipalities, isActive, sortBy } = search as {
      activities?: string[];
      municipalities?: number[];
      isActive?: boolean;
      sortBy: string;
    };
    const found = COMPANIES.filter(
      (entry) =>
        (!municipalities?.length ||
          municipalities.includes(entry.municipality!.id!)) &&
        (!activities ||
          entry.activities!.some(({ activity }) =>
            activities.includes(activity.id),
          )) &&
        (isActive === undefined || (entry.status!.id === 3) === isActive),
    );
    if (sortBy === "-incorporationDate") {
      found.sort((a, b) =>
        b.incorporationDate!.localeCompare(a.incorporationDate!),
      );
    }
    return { companies: found, count: found.length, total: found.length };
  },
};

type Lists = Pick<Gemi, "listMetadata" | "listCompanies">;

const live: Lists = {
  listMetadata: register.listMetadata,
  listCompanies: (filters, page) => listLiveCompanies(register, filters, page),
};

async function copy(): Promise<Lists> {
  const db = openDatabaseFile(":memory:");
  await copyGemi({
    db,
    gemi: register,
    pages: Infinity,
    sleep: async () => {},
  });
  return createCopiedGemi({ db });
}

const TODAY = "2026-12-30";

async function list(
  gemi: Lists,
  input: Parameters<typeof listCompanies>[1],
): Promise<string[] | string> {
  const found = await listCompanies(gemi, input, 1, TODAY);
  return typeof found === "string"
    ? found
    : found.companies.map(({ coNameEl }) => coNameEl);
}

describe.each([
  ["GEMI itself", async () => live],
  ["a copy of GEMI", copy],
])("search_companies on %s", (_name, open) => {
  it("finds a prefecture's active builders by when they were founded", async () => {
    const gemi = await open();
    expect(
      await list(gemi, {
        places: ["Χίος"],
        activities: ["41"],
        active: true,
        foundedFrom: "2025-01-01",
      }),
    ).toEqual(["ΔΟΚΙΜΗ 7", "ΔΟΚΙΜΗ 3", "ΔΟΚΙΜΗ 2"]);
  });

  it("tells a municipality from its prefecture, and closed from active", async () => {
    const gemi = await open();
    expect(await list(gemi, { places: ["Δήμος Οινουσσών"] })).toEqual([
      "ΔΟΚΙΜΗ 3",
    ]);
    expect(await list(gemi, { places: ["Χίος"], active: false })).toEqual([
      "ΔΟΚΙΜΗ 6",
    ]);
    expect(await list(gemi, { legalForms: ["Ι.Κ.Ε."] })).toContain("ΔΟΚΙΜΗ 3");
  });

  it("names the closest places instead of using a prefecture no longer kept", async () => {
    const answer = await list(await open(), { places: ["Αθήνα"] });
    expect(answer).toContain("Close to it: ΑΘΗΝΑΙΩΝ");
    expect(answer).not.toContain("Inadequate Info");
  });
});

it.each([
  ["Λασίθι", "prefecture ΛΑΣΙΘΙΟΥ"],
  ["Ηράκλειο", "prefecture ΗΡΑΚΛΕΙΟΥ"],
  ["Ηράκλεια", "municipality ΗΡΑΚΛΕΙΑΣ / ΣΕΡΡΩΝ"],
  ["νομός Χίου", "prefecture ΧΙΟΥ"],
])("knows the place %s", async (place, meant) => {
  const found = await listCompanies(live, { places: [place] }, 1, TODAY);
  if (typeof found === "string") throw new Error(found);
  expect(found.scope).toEqual([`in ${meant}`]);
});

it("says how many there are, and that closed ones may be missing", async () => {
  const found = await listCompanies(live, { places: ["Χίος"] }, 1, TODAY);
  if (typeof found === "string") throw new Error(found);
  const text = describeCompanies(found);
  expect(text).toContain("6 companies in GEMI in prefecture ΧΙΟΥ");
  expect(text).toContain("no place for many closed companies");
});

it("makes a copy from an older version searchable, and says so until then", async () => {
  const db = openDatabaseFile(":memory:");
  const settings = {
    db,
    gemi: register,
    pages: Infinity,
    sleep: async () => {},
  };
  await copyGemi(settings);
  // As the older version left it: no lists and no index.
  await db.write([
    { sql: "DROP TABLE company_filter" },
    { sql: "DELETE FROM state WHERE name = 'filters' OR name LIKE 'list:%'" },
  ]);
  await createSchema(db);
  const gemi = createCopiedGemi({ db });
  await expect(list(gemi, { places: ["Χίος"] })).rejects.toThrow(
    "next nightly update",
  );
  await copyGemi({ ...settings, pages: 0 });
  expect(await list(gemi, { places: ["Αττική"] })).toEqual(["ΔΟΚΙΜΗ 5"]);
});

it("covers a range of days exactly, with few prefixes", () => {
  expect(datePrefixes("2024-11-29", "2026-02-02")).toEqual([
    "20241129",
    "20241130",
    "202412",
    "2025",
    "202601",
    "20260201",
    "20260202",
  ]);
  expect(datePrefixes("2026-05-05", "2026-05-05")).toEqual(["20260505"]);
  expect(datePrefixes("2024-01-01", "2024-12-31")).toEqual(["2024"]);
});
