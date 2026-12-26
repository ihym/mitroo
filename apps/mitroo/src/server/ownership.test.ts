import { Client } from "@modelcontextprotocol/client";
import {
  EXTENSION_ID,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import type { FetchLike } from "@mitroo/sources/http";
import { describe, expect, it } from "vite-plus/test";
import type { OwnedCompany, OwnershipGraph } from "../shared/ownership";
import {
  describeOwnership,
  loadOwnership,
  MAX_LEVELS,
  withoutLegalForm,
} from "./ownership";
import { FAKE_GEMI_AFM, fakeGemi } from "./fake-gemi";
import { createMitrooServer } from "./server";
import { createSources } from "./sources";

// Invented companies and placeholder people. The tax IDs fail the check
// digit, which loadOwnership does not check, so none can belong to anyone.

interface Person {
  personName?: string;
  businessName?: string;
  role?: string;
  category?: string;
  percentage?: string;
  dtFrom?: string;
  dtTo?: string;
}

interface Record {
  afm: string;
  arGemi: number;
  coNameEl: string;
  legalType?: string;
  isBranch?: boolean;
  persons: Person[];
}

const TODAY = "2026-11-04";
const partner = (name: string, extra: Partial<Person> = {}): Person => ({
  personName: name,
  role: "Εταίρος - Μέλος",
  category: "Εταίροι",
  dtFrom: "2020-01-01",
  ...extra,
});
const companyPartner = (name: string, extra: Partial<Person> = {}): Person => ({
  businessName: name,
  role: "Εταίρος - Μέλος",
  category: "Εταίροι",
  dtFrom: "2020-01-01",
  ...extra,
});
const record = (
  n: number,
  coNameEl: string,
  persons: Person[],
  extra: Partial<Record> = {},
): Record => ({
  afm: `0999900${String(n).padStart(2, "0")}`,
  arGemi: 990_000_000_000 + n * 1000,
  coNameEl,
  persons,
  ...extra,
});

/** A GEMI whose name search, like the real one, matches loosely. */
function register(records: Record[]) {
  const searches: string[] = [];
  const squeeze = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, "");
  const fetch: FetchLike = async (url) => {
    const { pathname, searchParams } = new URL(url);
    if (!pathname.endsWith("/companies")) {
      return new Response("Not found", { status: 404 });
    }
    const afm = searchParams.get("afm");
    const name = searchParams.get("name");
    searches.push(afm ?? name ?? "");
    const results = records.filter((entry) =>
      afm
        ? entry.afm === afm
        : squeeze(entry.coNameEl).includes(squeeze(name ?? "")),
    );
    return Response.json({
      searchMetadata: {
        totalCount: results.length,
        resultsOffset: 0,
        resultsSize: String(results.length),
      },
      searchResults: results.map((entry) => ({
        ...entry,
        arGemi: String(entry.arGemi),
        legalType: entry.legalType ? { id: 1, descr: entry.legalType } : null,
        status: { id: 3, descr: "Ενεργή" },
        isBranch: entry.isBranch ?? false,
      })),
    });
  };
  const sources = createSources({
    gemiApiKey: "test",
    fetch,
    sleep: async () => {},
  });
  return {
    searches,
    load: async (afm: string) => {
      const result = await loadOwnership(sources, afm, TODAY);
      if (result.status !== "found") throw new Error(result.status);
      return result.root;
    },
  };
}

/** The tree as lines, for comparing at a glance. */
function outline(company: OwnedCompany, depth = 0): string[] {
  return company.owners.flatMap((owner) => {
    const holder = owner.holder;
    const line = `${"  ".repeat(depth)}${owner.name} [${owner.roles.join(", ")}${owner.share ? ` ${owner.share}` : ""}] ${
      holder.kind === "person"
        ? "person"
        : "found" in holder
          ? `→ ${holder.found.name}`
          : "repeat" in holder
            ? `repeat ${holder.repeat.afm}`
            : holder.unresolved.reason
    }`;
    return [
      line,
      ...(holder.kind === "company" && "found" in holder
        ? outline(holder.found, depth + 1)
        : []),
    ];
  });
}

describe("loadOwnership", () => {
  it("follows partner companies up to the people who own them", async () => {
    const gemi = register([
      record(1, "ΑΛΦΑ ΤΕΧΝΙΚΗ ΜΟΝΟΠΡΟΣΩΠΗ Ι.Κ.Ε.", [
        companyPartner("ΒΗΤΑ ΣΥΜΜΕΤΟΧΕΣ Ε Π Ε", { percentage: "100%" }),
        // A manager alone is not an owner.
        {
          personName: "ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ Α",
          role: "Διαχειριστής",
          category: "Λοιπές ιδιότητες διοίκησης",
          percentage: "-",
        },
        // Nor is a former partner.
        partner("ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ Β", { dtTo: "2024-12-02" }),
      ]),
      record(2, "ΒΗΤΑ ΣΥΜΜΕΤΟΧΕΣ Ε.Π.Ε", [
        // One person listed twice: as partner, and as partner and manager.
        partner("ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ Α", { percentage: "" }),
        partner("ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ Α", { role: "Μέλος & Διαχειριστής" }),
        partner("ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ Γ"),
      ]),
    ]);

    const root = await gemi.load("099990001");

    expect(root.name).toBe("ΑΛΦΑ ΤΕΧΝΙΚΗ ΜΟΝΟΠΡΟΣΩΠΗ Ι.Κ.Ε.");
    expect(outline(root)).toEqual([
      "ΒΗΤΑ ΣΥΜΜΕΤΟΧΕΣ Ε Π Ε [Εταίρος - Μέλος 100%] → ΒΗΤΑ ΣΥΜΜΕΤΟΧΕΣ Ε.Π.Ε",
      "  ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ Α [Εταίρος - Μέλος, Μέλος & Διαχειριστής] person",
      "  ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ Γ [Εταίρος - Μέλος] person",
    ]);
    // The company asked about, then its one partner company; nobody else.
    expect(gemi.searches).toEqual(["099990001", "ΒΗΤΑ ΣΥΜΜΕΤΟΧΕΣ Ε Π Ε"]);
  });

  it("finds a partner company whose legal form the register spells out", async () => {
    const gemi = register([
      record(1, "ΑΛΦΑ ΙΚΕ", [companyPartner("ΓΑΜΜΑ ΕΜΠΟΡΙΚΗ ΕΠΕ")]),
      record(3, "ΓΑΜΜΑ ΕΜΠΟΡΙΚΗ ΕΤΑΙΡΕΙΑ ΠΕΡΙΟΡΙΣΜΕΝΗΣ ΕΥΘΥΝΗΣ", [
        partner("ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ Α"),
      ]),
    ]);

    const root = await gemi.load("099990001");

    expect(outline(root)[0]).toContain(
      "→ ΓΑΜΜΑ ΕΜΠΟΡΙΚΗ ΕΤΑΙΡΕΙΑ ΠΕΡΙΟΡΙΣΜΕΝΗΣ ΕΥΘΥΝΗΣ",
    );
    expect(gemi.searches.slice(1)).toEqual([
      "ΓΑΜΜΑ ΕΜΠΟΡΙΚΗ ΕΠΕ",
      "ΓΑΜΜΑ ΕΜΠΟΡΙΚΗ",
    ]);
  });

  it("follows no company it cannot tell apart, abroad or missing", async () => {
    const gemi = register([
      record(1, "ΑΛΦΑ Α.Ε.", [
        companyPartner("ΔΕΛΤΑ ΣΥΜΜΕΤΟΧΕΣ Ι.Κ.Ε.", { role: "Μέτοχος" }),
        companyPartner("ΔΟΚΙΜΑΣΤΙΚΗ HOLDINGS LTD", { role: "Μέτοχος" }),
        // Fuzzy matches with other names do not count.
        companyPartner("ΕΨΙΛΟΝ", { role: "Μέτοχος" }),
      ]),
      record(4, "ΔΕΛΤΑ ΣΥΜΜΕΤΟΧΕΣ Ι.Κ.Ε.", []),
      record(5, "ΔΕΛΤΑ ΣΥΜΜΕΤΟΧΕΣ ΙΚΕ", []),
      record(6, "ΔΕΛΤΑ ΣΥΜΜΕΤΟΧΕΣ Ι.Κ.Ε. - ΥΠΟΚΑΤΑΣΤΗΜΑ", [], {
        isBranch: true,
      }),
      record(7, "ΕΨΙΛΟΝ ΤΕΧΝΙΚΗ Α.Ε.", []),
    ]);

    const root = await gemi.load("099990001");

    expect(outline(root)).toEqual([
      "ΔΕΛΤΑ ΣΥΜΜΕΤΟΧΕΣ Ι.Κ.Ε. [Μέτοχος] several",
      "ΔΟΚΙΜΑΣΤΙΚΗ HOLDINGS LTD [Μέτοχος] not-in-gemi",
      "ΕΨΙΛΟΝ [Μέτοχος] not-in-gemi",
    ]);
    const several = root.owners[0]!.holder;
    expect(
      several.kind === "company" && "unresolved" in several
        ? several.unresolved
        : null,
    ).toEqual({
      reason: "several",
      candidates: [
        { name: "ΔΕΛΤΑ ΣΥΜΜΕΤΟΧΕΣ Ι.Κ.Ε.", afm: "099990004", detail: "Ενεργή" },
        { name: "ΔΕΛΤΑ ΣΥΜΜΕΤΟΧΕΣ ΙΚΕ", afm: "099990005", detail: "Ενεργή" },
      ],
    });
  });

  it("shows a company once when ownership goes round", async () => {
    const gemi = register([
      record(1, "ΑΛΦΑ Ε.Π.Ε.", [companyPartner("ΒΗΤΑ Ε.Π.Ε.")]),
      record(2, "ΒΗΤΑ Ε.Π.Ε.", [companyPartner("ΑΛΦΑ Ε.Π.Ε.")]),
    ]);

    const root = await gemi.load("099990001");

    expect(outline(root)).toEqual([
      "ΒΗΤΑ Ε.Π.Ε. [Εταίρος - Μέλος] → ΒΗΤΑ Ε.Π.Ε.",
      "  ΑΛΦΑ Ε.Π.Ε. [Εταίρος - Μέλος] repeat 099990001",
    ]);
  });

  it(`looks up ${MAX_LEVELS} levels of partner companies at most`, async () => {
    const names = ["ΑΛΦΑ", "ΒΗΤΑ", "ΓΑΜΜΑ", "ΔΕΛΤΑ", "ΕΨΙΛΟΝ", "ΖΗΤΑ"];
    const gemi = register(
      names.map((name, index) =>
        record(
          index + 1,
          `${name} Ι.Κ.Ε.`,
          names[index + 1]
            ? [companyPartner(`${names[index + 1]} Ι.Κ.Ε.`)]
            : [],
        ),
      ),
    );

    const root = await gemi.load("099990001");

    expect(outline(root).map((line) => line.trim())).toEqual([
      "ΒΗΤΑ Ι.Κ.Ε. [Εταίρος - Μέλος] → ΒΗΤΑ Ι.Κ.Ε.",
      "ΓΑΜΜΑ Ι.Κ.Ε. [Εταίρος - Μέλος] → ΓΑΜΜΑ Ι.Κ.Ε.",
      "ΔΕΛΤΑ Ι.Κ.Ε. [Εταίρος - Μέλος] → ΔΕΛΤΑ Ι.Κ.Ε.",
      "ΕΨΙΛΟΝ Ι.Κ.Ε. [Εταίρος - Μέλος] limit",
    ]);
    expect(gemi.searches).toHaveLength(1 + MAX_LEVELS);
  });
});

describe("withoutLegalForm", () => {
  it("drops legal forms however they are written", () => {
    expect(withoutLegalForm("ΣΙΓΜΑ ΣΥΜΜΕΤΟΧΕΣ Ε Π Ε")).toBe("ΣΙΓΜΑ ΣΥΜΜΕΤΟΧΕΣ");
    expect(withoutLegalForm("ΤΑΥ CON OIL ΜΟΝΟΠΡΟΣΩΠΗ Ι.Κ.Ε.")).toBe(
      "ΤΑΥ CON OIL",
    );
    expect(
      withoutLegalForm("Ωμέγα Τεχνική Εταιρεία Περιορισμένης Ευθύνης"),
    ).toBe("ΩΜΕΓΑ ΤΕΧΝΙΚΗ");
    // Latin letters typed for Greek ones.
    expect(withoutLegalForm("ΚΑΠΠΑ A.E.")).toBe("ΚΑΠΠΑ");
    // Words that only start like a legal form stay.
    expect(withoutLegalForm("ΕΠΕΝΔΥΣΕΙΣ ΑΕΡΟΣ")).toBe("ΕΠΕΝΔΥΣΕΙΣ ΑΕΡΟΣ");
  });
});

describe("describeOwnership", () => {
  const graph = (root: OwnedCompany): OwnershipGraph => ({
    view: "ownership",
    afm: root.afm,
    asOf: "2026-11-04T10:00:00Z",
    result: { status: "found", root },
  });

  it("tells the model the chain and where it stops", () => {
    const text = describeOwnership(
      graph({
        name: "ΑΛΦΑ Ι.Κ.Ε.",
        afm: "099990001",
        arGemi: 990000001000,
        legalType: "ΙΚΕ",
        status: "Ενεργή",
        owners: [
          {
            name: "ΒΗΤΑ Ε Π Ε",
            roles: ["Εταίρος - Μέλος"],
            share: "100%",
            since: "2020-01-01",
            holder: {
              kind: "company",
              found: {
                name: "ΒΗΤΑ Ε.Π.Ε",
                afm: "099990002",
                arGemi: 990000002000,
                legalType: "ΕΠΕ",
                status: "Ενεργή",
                owners: [
                  {
                    name: "ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ Α",
                    roles: ["Μέλος & Διαχειριστής"],
                    share: null,
                    since: "2020-01-01",
                    holder: { kind: "person" },
                  },
                ],
              },
            },
          },
        ],
      }),
    );

    expect(text).toContain("People end each branch");
    expect(text).toContain(
      "- ΒΗΤΑ Ε Π Ε: company, Εταίρος - Μέλος, 100%, since 2020-01-01; in GEMI as ΒΗΤΑ Ε.Π.Ε (ΑΦΜ 099990002, ΕΠΕ, Ενεργή). Its owners:",
    );
    expect(text).toContain(
      "  - ΔΟΚΙΜΑΣΤΙΚΟ ΠΡΟΣΩΠΟ Α: person, Μέλος & Διαχειριστής, since 2020-01-01",
    );
  });

  it("says an ΑΕ usually lists only its board", () => {
    const text = describeOwnership(
      graph({
        name: "ΑΛΦΑ Α.Ε.",
        afm: "099990001",
        arGemi: 990000001000,
        legalType: "ΑΕ",
        status: "Ενεργή",
        owners: [],
      }),
    );

    expect(text).toContain("GEMI lists no current partners or shareholders");
    expect(text).toContain("usually lists only the board");
  });
});

describe("the company_ownership tool", () => {
  async function connect() {
    const server = createMitrooServer({
      sources: createSources({ gemiApiKey: "test", fetch: fakeGemi }),
      widgetHtml: async () => "",
      today: () => new Date("2026-11-04T12:00:00Z"),
    });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client(
      { name: "test", version: "0.0.0" },
      {
        capabilities: {
          extensions: { [EXTENSION_ID]: { mimeTypes: [RESOURCE_MIME_TYPE] } },
        },
      },
    );
    await client.connect(clientTransport);
    return client;
  }

  it("answers the widget with the graph and the model in text", async () => {
    const client = await connect();

    const result = await client.callTool({
      name: "company_ownership",
      arguments: { afm: FAKE_GEMI_AFM },
    });

    const graph = result.structuredContent as unknown as OwnershipGraph;
    expect(graph).toMatchObject({
      view: "ownership",
      afm: FAKE_GEMI_AFM,
      result: { status: "found", root: { arGemi: 143321901000, owners: [] } },
    });
    // The fake is an ΑΕ with a board and no partners, as most are.
    const [first] = result.content as { text: string }[];
    expect(first?.text).toContain("usually lists only the board");
  });

  it("refuses a tax ID whose check digit is wrong", async () => {
    const client = await connect();

    const result = await client.callTool({
      name: "company_ownership",
      arguments: { afm: "099990001" },
    });

    expect(result.isError).toBe(true);
  });
});
