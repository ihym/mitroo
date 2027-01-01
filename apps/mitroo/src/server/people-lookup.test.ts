import {
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GemiCompany, GemiCompanySearch } from "@mitroo/sources/gemi";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { clearCache } from "./cache";
import {
  codesOf,
  decodeLookup,
  encodeLookup,
  entriesOf,
  isFullName,
  LOOKUP_ASSET,
  namesFather,
  namesPerson,
  sameWrittenName,
} from "./people-lookup";
import { createLookupLoader, createSurnamesLoader } from "./people-lookup-file";
import { type LookupPart, readPart } from "./people-register";
import { encodeSurnames, SURNAMES_ASSET } from "./surnames";

const HEADER = {
  next: 0,
  total: 1,
  startedAt: "2026-12-20T00:00:00.000Z",
  completeAsOf: "2026-12-20T00:00:00.000Z",
};

function company(number: number, ...names: string[]): GemiCompany {
  return {
    arGemi: number * 1000,
    coNameEl: `ΕΤΑΙΡΕΙΑ ${number}`,
    afm: "099900016",
    persons: names.map((personName) => ({ personName, businessName: null })),
  };
}

const fileOf = (...companies: GemiCompany[]) =>
  encodeLookup(HEADER, entriesOf(companies));
const lookupOf = (...companies: GemiCompany[]) =>
  decodeLookup(fileOf(...companies));

describe("the people lookup", () => {
  const lookup = lookupOf(
    company(1, "ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ ΠΕΤΡΟΣ"),
    company(2, "ΔΟΚΙΜΑΣΤΙΚΟΣ ΝΙΚΟΛΑΟΣ ΓΕΩΡΓΙΟΣ"),
    company(3, "ΔΟΚΙΜΑΣΤΙΚΗ-ΔΕΥΤΕΡΗ ΜΑΡΙΑ"),
    company(4, "ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ ΙΩΑΝΝΗΣ"),
  );

  it.each([
    ["Δοκιμαστικός Γεώργιος", [4000, 2000, 1000]],
    ["γεώργιος δοκιμαστικός", [4000, 2000, 1000]],
    ["Dokimastikos Georgios", [4000, 2000, 1000]],
    ["ΔOKIMAΣTIKOΣ ΓEΩPΓIOΣ", [4000, 2000, 1000]],
    // The father's name leaves only the companies under both codes.
    ["Δοκιμαστικός Γεώργιος Πέτρος", [1000]],
    ["Δευτέρη Μαρία", [3000]],
    ["Δοκιμαστική Μαρία", [3000]],
    ["Δοκιμαστικός", []],
    ["", []],
  ])("knows where to look for %s", (name, companies) => {
    expect(lookup.candidates(name)).toEqual(companies);
  });

  it.each(["Stavros", "Stauros", "Σταύρος"])(
    "finds a first name typed %s",
    (first) => {
      const held = "ΔΟΚΙΜΑΣΤΙΚΟΣ ΣΤΑΥΡΟΣ ΕΥΑΓΓΕΛΟΣ";
      const asked = `Dokimastikos ${first} Evangelos`;
      expect(lookupOf(company(5, held)).candidates(asked)).toEqual([5000]);
      expect(namesPerson(held, asked)).toBe(true);
    },
  );

  it("files no code for two first names, which thousands share", () => {
    expect(codesOf("ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ ΠΕΤΡΟΣ").size).toBe(2);
    expect(lookup.candidates("Γεώργιος Πέτρος")).toEqual([]);
  });

  it("holds no name, and leaves branches and unnamed people out", () => {
    const { companies } = entriesOf([
      company(1, "ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ"),
      { ...company(2, "ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ"), isBranch: true },
      // A branch GEMI does not mark as one.
      { ...company(2, "ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ"), arGemi: 2001 },
      { ...company(3), persons: [{ personName: null, businessName: "ΑΕ" }] },
    ]);
    expect(companies).toEqual([1000]);
  });

  it("lets several names share a code", () => {
    const names = Array.from(
      { length: 3000 },
      (_, n) => `ΔΟΚΙΜΗ Ν${"Α".repeat(n % 7)}Β${n}`,
    );
    const codes = names.flatMap((name) => [...codesOf(name)]);
    expect(new Set(codes).size).toBeLessThan(codes.length);
    expect(Math.max(...codes)).toBeLessThan(262_144);
  });

  it("refuses a file that is cut short", () => {
    expect(() => decodeLookup(fileOf(company(1)).subarray(0, 200))).toThrow();
  });

  it.each([
    ["ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ ΠΕΤΡΟΣ", "Γεώργιος Δοκιμαστικός", false],
    ["ΔΟΚΙΜΑΣΤΙΚΟΣ ΠΕΤΡΟΣ ΓΕΩΡΓΙΟΣ", "Γεώργιος Δοκιμαστικός", true],
    ["ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ ΓΕΩΡΓΙΟΣ", "Δοκιμαστικός Γεώργιος", false],
    // Nothing says whose name it is without a third word.
    ["ΓΕΩΡΓΙΟΣ ΔΟΚΙΜΑΣΤΙΚΟΣ", "Δοκιμαστικός Γεώργιος", false],
    // The son, when the father was asked for.
    ["ΔΟΚΙΜΑΣΤΙΚΟΣ ΠΕΤΡΟΣ ΓΕΩΡΓΙΟΣ", "Δοκιμαστικός Γεώργιος Πέτρος", true],
    ["ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ ΠΕΤΡΟΣ", "Δοκιμαστικός Γεώργιος Πέτρος", false],
    ["ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ ΠΕΤΡΟΣ", "Γεώργιος Πέτρος Δοκιμαστικός", false],
  ])("knows whether %s has only a father called %s", (held, asked, father) => {
    expect(namesPerson(held, asked)).toBe(true);
    expect(namesFather(held, asked)).toBe(father);
  });

  it("does not take a father for the son of the same names", () => {
    const son = "ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ ΠΕΤΡΟΣ";
    expect(sameWrittenName(son, son)).toBe(true);
    expect(sameWrittenName(son, "ΔΟΚΙΜΑΣΤΙΚΟΣ  ΓΕΩΡΓΙΟΣ")).toBe(true);
    expect(sameWrittenName(son, "ΔΟΚΙΜΑΣΤΙΚΟΣ ΠΕΤΡΟΣ ΓΕΩΡΓΙΟΣ")).toBe(false);
  });

  it("tells a whole name from part of one", () => {
    expect(isFullName("Δοκιμαστικός Γ.")).toBe(false);
    expect(isFullName("Δοκιμαστικός Γεώργιος")).toBe(true);
    expect(namesPerson("ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ", "Γεώργιος Δοκιμαστικός")).toBe(
      true,
    );
    expect(namesPerson("ΔΟΚΙΜΑΣΤΙΚΟΣ ΠΕΤΡΟΣ", "Γεώργιος Δοκιμαστικός")).toBe(
      false,
    );
  });
});

describe("reading the register", () => {
  /** GEMI with these companies, two to a page; `down` offsets fail. */
  function register(companies: GemiCompany[], down: number[] = []) {
    const asked: number[] = [];
    return {
      asked,
      gemi: {
        listMetadata: async () => [
          { id: 1, descr: "ΑΕ" },
          { id: 16, descr: "ΑΤΟΜΙΚΗ" },
        ],
        async scanCompanies({ offset = 0, legalTypes }: GemiCompanySearch) {
          expect(legalTypes).toEqual([1]);
          asked.push(offset);
          if (down.includes(offset)) throw new Error("GEMI is down");
          const page = companies.slice(offset, offset + 2);
          return {
            companies: page,
            count: page.length,
            total: companies.length,
          };
        },
      },
    };
  }
  const sleep = async () => {};
  const read = (
    companies: GemiCompany[],
    last: LookupPart | null = null,
    pages = 100,
    down?: number[],
  ) => readPart({ gemi: register(companies, down).gemi, last, pages, sleep });
  const found = ({ header, entries }: LookupPart) =>
    decodeLookup(encodeLookup(header, entries))
      .candidates("Δοκιμαστικός Γεώργιος")
      .sort((a, b) => a - b);

  const NAME = "ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ";
  const five = [1, 2, 3, 4, 5].map((n) => company(n, NAME));

  it("reads it in parts, complete only at the end", async () => {
    const first = await read(five, null, 1);
    expect(first.header).toMatchObject({ next: 2, completeAsOf: null });
    expect(found(first)).toEqual([1000, 2000]);

    const second = await read(five, first);
    expect(second.header.next).toBe(0);
    expect(second.header.completeAsOf).toBe(first.header.startedAt);
    expect(found(second)).toEqual([1000, 2000, 3000, 4000, 5000]);
  });

  it("keeps what came before GEMI went down, and goes on from there", async () => {
    const cut = await read(five, null, 100, [4]);
    expect(cut.header).toMatchObject({ next: 4, completeAsOf: null });
    expect(found(await read(five, cut))).toHaveLength(5);
    await expect(read(five, null, 100, [0])).rejects.toThrow("GEMI is down");
  });

  it("drops people and companies no longer there, and adds new ones", async () => {
    const many = Array.from({ length: 30 }, (_, n) => company(n + 1, NAME));
    const before = await read(many);
    const after = many
      .filter(({ arGemi }) => arGemi !== 2000)
      .map((c) => (c.arGemi === 3000 ? company(3, "ΔΟΚΙΜΑΣΤΙΚΟΣ ΠΕΤΡΟΣ") : c));
    after.push(company(31, NAME));
    expect(found(await read(after, before))).toEqual(
      [1, ...Array.from({ length: 28 }, (_, n) => n + 4)].map((n) => n * 1000),
    );
  });

  it("reads the newest companies every night", async () => {
    const whole = await read(five);
    const more = [...five, company(6, NAME)];
    expect(found(await read(more, whole, 1))).toContain(6000);
  });

  it("gives the surnames people share, and no other name", async () => {
    const first = ["ΓΕΩΡΓΙΟΣ", "ΜΑΡΙΑ", "ΠΕΤΡΟΣ", "ΕΛΕΝΗ", "ΙΩΑΝΝΗΣ"];
    const { surnames } = await read(
      first.map((name, n) =>
        company(n + 1, `ΔΟΚΙΜΑΣΤΙΚΟΣ ${name}`, `ΣΠΑΝΙΟΣ${name} ${name}`),
      ),
    );
    expect(surnames).toEqual(["ΔΟΚΙΜΑΣΤΙΚΟΣ"]);
  });

  it("refuses a register that lost its people or its order", async () => {
    const whole = await read(five);
    await expect(
      read(
        five.map(({ arGemi }) => company(arGemi / 1000)),
        whole,
      ),
    ).rejects.toThrow("over a tenth");
    await expect(read([...five].reverse())).rejects.toThrow("not in order");
  });
});

describe("getting the published file", () => {
  const dir = mkdtempSync(join(tmpdir(), "mitroo-lookup-"));
  const file = join(dir, LOOKUP_ASSET);
  afterEach(() => clearCache(dir));
  const name = "Δοκιμαστικός Γεώργιος";
  const published = (number: number) =>
    vi.fn(
      async () =>
        new Response(
          new Uint8Array(fileOf(company(number, "ΔΟΚΙΜΑΣΤΙΚΟΣ ΓΕΩΡΓΙΟΣ"))),
        ),
    );
  const failing = () => vi.fn(async () => new Response("", { status: 404 }));
  const twoDaysAgo = () => {
    const time = Date.now() / 1000 - 2 * 24 * 60 * 60;
    utimesSync(file, time, time);
  };

  it("downloads it once a day, for every search and process", async () => {
    const fetch = published(1);
    const load = createLookupLoader({ dir, fetch });
    await Promise.all([load(), load()]);
    expect((await load()).candidates(name)).toEqual([1000]);
    await createLookupLoader({ dir, fetch })();
    expect(fetch).toHaveBeenCalledTimes(1);

    twoDaysAgo();
    const newer = createLookupLoader({ dir, fetch: published(2) });
    expect((await newer()).candidates(name)).toEqual([2000]);
  });

  it("uses the copy it has when GitHub fails, and asks again later", async () => {
    await createLookupLoader({ dir, fetch: published(1) })();
    twoDaysAgo();
    const fetch = failing();
    const load = createLookupLoader({ dir, fetch });
    expect((await load()).candidates(name)).toEqual([1000]);
    expect((await load()).candidates(name)).toEqual([1000]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("fails without a copy, and gets past a damaged one", async () => {
    await expect(
      createLookupLoader({ dir: null, fetch: failing() })(),
    ).rejects.toThrow("404");
    await createLookupLoader({ dir, fetch: published(1) })();
    writeFileSync(file, "damaged");
    const load = createLookupLoader({ dir, fetch: published(2) });
    expect((await load()).candidates(name)).toEqual([2000]);
  });

  it("keeps the surname list the same way, until the cache is cleared", async () => {
    const fetch = vi.fn(
      async () =>
        new Response(new Uint8Array(encodeSurnames(["ΔΟΚΙΜΑΣΤΙΚΟΣ"]))),
    );
    await createSurnamesLoader({ dir, fetch })();
    const again = await createSurnamesLoader({ dir, fetch })();
    expect(again.suggest("Δοκιμαστκός Γεώργιος")).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    clearCache(dir);
    await createSurnamesLoader({ dir, fetch })();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("goes by the names the workflow publishes", () => {
    const workflow = readFileSync(
      new URL(
        "../../../../.github/workflows/people-lookup.yml",
        import.meta.url,
      ),
      "utf8",
    );
    expect(workflow).toContain(`ASSET: ${LOOKUP_ASSET}\n`);
    expect(workflow).toContain(`SURNAMES: ${SURNAMES_ASSET}\n`);
    rmSync(dir, { recursive: true, force: true });
  });
});
