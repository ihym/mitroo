import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliCompressSync } from "node:zlib";
import type { GemiCompany } from "@mitroo/sources/gemi";
import { afterAll, afterEach, describe, expect, it, vi } from "vite-plus/test";
import { clearCache } from "./cache";
import {
  createCompanyNames,
  NAMES_ASSET,
  NAMES_FILE,
  updateNames,
} from "./company-names";
import { readPart } from "./people-register";

const ALL = { first: 0, last: Number.MAX_SAFE_INTEGER };
const ACTIVE = { id: 3, descr: "Ενεργή" };
const dir = mkdtempSync(join(tmpdir(), "mitroo-names-"));
const file = join(dir, NAMES_FILE);
const made = join(dir, "made.sqlite");
afterEach(() => {
  clearCache(dir);
  rmSync(made, { force: true });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function company(
  number: number,
  coNameEl: string,
  more: Partial<GemiCompany> = {},
): GemiCompany {
  return {
    arGemi: number * 1000,
    coNameEl,
    afm: `0999${String(number).padStart(5, "0")}`,
    status: ACTIVE,
    ...more,
  };
}

/** GitHub holding a file with these companies. */
function published(...companies: GemiCompany[]) {
  updateNames(made, [{ companies, ...ALL }]);
  const bytes = new Uint8Array(brotliCompressSync(readFileSync(made)));
  return vi.fn(async () => new Response(bytes));
}

const namesIn = (found: GemiCompany[] | "downloading" | null) =>
  Array.isArray(found) ? found.map(({ coNameEl }) => coNameEl) : found;

describe("the companies' names", () => {
  it("finds a company by any word of its name, as people type it", async () => {
    const fetch = published(
      company(1, "ΔΟΚΙΜΗ ΤΕΧΝΟΛΟΓΙΕΣ ΠΛΗΡΟΦΟΡΙΚΗΣ Α.Ε."),
      company(2, "ΑΛΦΑ ΒΗΤΑ Ο.Ε.", {
        coTitlesEl: ["OPENDOKIMI"],
        municipality: { id: 5, descr: "ΔΟΚΙΜΗΣ" },
      }),
      company(3, "ΓΑΜΜΑ Ι.Κ.Ε.", { coTitlesEn: ["SUNFLOWER TRADING"] }),
      company(4, "ΔΕΛΤΑ Α.Ε.", { coTitlesEl: ["Δ.Ο.Κ. Α.Ε."] }),
    );
    const names = createCompanyNames({ dir, fetch });
    const search = async (name: string) => namesIn(await names.search(name));

    const long = ["ΔΟΚΙΜΗ ΤΕΧΝΟΛΟΓΙΕΣ ΠΛΗΡΟΦΟΡΙΚΗΣ Α.Ε."];
    expect(await search("δοκιμή")).toEqual(long);
    expect(await search("pliroforikis")).toEqual(long);
    expect(await search("dokimi texnolog")).toEqual(long);
    expect(await search("open dokimi")).toEqual(["ΑΛΦΑ ΒΗΤΑ Ο.Ε."]);
    expect(await search("sunflower")).toEqual(["ΓΑΜΜΑ Ι.Κ.Ε."]);
    expect(await search("ΔΟΚ ΑΕ")).toContain("ΔΕΛΤΑ Α.Ε.");
    expect(await search("ωμέγα")).toEqual([]);
    // Search syntax in a name is only text.
    expect(await search('" NOT *')).toEqual([]);
    expect(await names.search("βήτα")).toMatchObject([
      {
        arGemi: 2000,
        afm: "099900002",
        status: { descr: "Ενεργή" },
        municipality: { descr: "ΔΟΚΙΜΗΣ" },
      },
    ]);
  });

  it("leaves out sole traders, people's own tax IDs and branches", async () => {
    const fetch = published(
      company(1, "ΔΟΚΙΜΗ Α.Ε."),
      company(2, "ΔΟΚΙΜΗ ΓΕΩΡΓΙΟΣ", {
        legalType: { id: 16, descr: "ΑΤΟΜΙΚΗ" },
      }),
      company(3, "ΔΟΚΙΜΗ (Υποκατάστημα)", { isBranch: true }),
      company(5, "ΔΟΚΙΜΗ Ο.Ε.", { afm: "012345678" }),
      { ...company(4, "ΔΟΚΙΜΗ (Υποκατάστημα)"), arGemi: 4001 },
    );
    const names = createCompanyNames({ dir, fetch });
    expect(namesIn(await names.search("δοκιμη"))).toEqual(["ΔΟΚΙΜΗ Α.Ε."]);
  });

  it("follows the register as the nights read it again", async () => {
    const gemi = (companies: GemiCompany[]) => ({
      listMetadata: async () => [{ id: 1, descr: "ΑΕ" }],
      scanCompanies: async ({ offset = 0 }) => {
        const page = companies.slice(offset, offset + 2);
        return { companies: page, count: page.length, total: companies.length };
      },
    });
    const night = async (...companies: GemiCompany[]) =>
      updateNames(
        made,
        (
          await readPart({
            gemi: gemi(companies),
            last: null,
            pages: 100,
            sleep: async () => {},
          })
        ).names,
      );
    await night(
      company(1, "ΠΡΩΤΗ"),
      company(2, "ΔΕΥΤΕΡΗ"),
      company(3, "ΤΡΙΤΗ"),
    );
    const count = await night(company(1, "ΠΡΩΤΗ ΝΕΑ"), company(3, "ΤΡΙΤΗ"));
    expect(count).toBe(2);

    const bytes = new Uint8Array(brotliCompressSync(readFileSync(made)));
    const names = createCompanyNames({
      dir,
      fetch: async () => new Response(bytes),
    });
    expect(namesIn(await names.search("πρωτη"))).toEqual(["ΠΡΩΤΗ ΝΕΑ"]);
    expect(await names.search("δευτερη")).toEqual([]);
  });

  it("downloads the file once, and a newer one after a week", async () => {
    const fetch = published(company(1, "ΔΟΚΙΜΗ ΕΝΑ"));
    const names = createCompanyNames({ dir, fetch });
    await Promise.all([names.search("δοκιμη"), names.search("δοκιμη")]);
    await createCompanyNames({ dir, fetch }).search("δοκιμη");
    expect(fetch).toHaveBeenCalledTimes(1);

    const old = Date.now() / 1000 - 8 * 24 * 60 * 60;
    utimesSync(file, old, old);
    rmSync(made);
    const newer = published(company(2, "ΔΟΚΙΜΗ ΔΥΟ"));
    const later = createCompanyNames({ dir, fetch: newer });
    // The one at hand answers while the newer one comes.
    expect(namesIn(await later.search("δοκιμη"))).toEqual(["ΔΟΚΙΜΗ ΕΝΑ"]);
    await vi.waitFor(async () =>
      expect(namesIn(await later.search("δοκιμη"))).toEqual(["ΔΟΚΙΜΗ ΔΥΟ"]),
    );
    expect(newer).toHaveBeenCalledTimes(1);
  });

  it("does not keep a search waiting for a slow download", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const fetch = () => new Promise<Response>(() => {});
      const search = createCompanyNames({ dir, fetch }).search("δοκιμη");
      await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1));
      await vi.advanceTimersByTimeAsync(20_000);
      expect(await search).toBe("downloading");
    } finally {
      vi.useRealTimers();
    }
  });

  it("has nothing while GitHub fails, and gets past a damaged file", async () => {
    const failing = vi.fn(async () => new Response("", { status: 404 }));
    const without = createCompanyNames({ dir, fetch: failing });
    expect(await without.search("δοκιμη")).toBeNull();
    expect(await without.search("δοκιμη")).toBeNull();
    expect(failing).toHaveBeenCalledTimes(1);

    const garbled = async () =>
      new Response(new Uint8Array(brotliCompressSync(Buffer.from("no"))));
    expect(
      await createCompanyNames({ dir, fetch: garbled }).search("δοκιμη"),
    ).toBeNull();
    expect(readdirSync(dir)).toEqual([]);

    writeFileSync(file, "damaged");
    const fetch = published(company(1, "ΔΟΚΙΜΗ"));
    expect(
      await createCompanyNames({ dir, fetch }).search("δοκιμη"),
    ).toHaveLength(1);
  });

  it("goes by the name the workflow publishes", () => {
    const workflow = readFileSync(
      new URL(
        "../../../../.github/workflows/people-lookup.yml",
        import.meta.url,
      ),
      "utf8",
    );
    expect(workflow).toContain(`NAMES: ${NAMES_ASSET}\n`);
  });
});
