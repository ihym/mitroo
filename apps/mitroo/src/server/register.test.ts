import { Client } from "@modelcontextprotocol/client";
import {
  EXTENSION_ID,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vite-plus/test";
import type { Branch, CompanyOverview } from "../shared/overview";
import { fakeAade } from "./fake-aade";
import { FAKE_GEMI_AFM, fakeGemi } from "./fake-gemi";
import { createMitrooServer } from "./server";
import { registerWithin, titledAsAmendment } from "./overview";
import { createSources } from "./sources";

/** GEMI and ΑΑΔΕ from the fakes; KIMDIS and Diavgeia with nothing to report. */
async function connect(gemi: typeof fakeGemi = fakeGemi) {
  const server = createMitrooServer({
    sources: createSources({
      gemiApiKey: "test",
      sleep: async () => {},
      fetch: async (url, init) => {
        const { hostname, searchParams } = new URL(url);
        if (hostname === "opendata-api.businessportal.gr") {
          return gemi(url, init);
        }
        if (hostname === "www.aade.gr") return fakeAade(url);
        if (hostname === "cerpp.eprocurement.gov.gr") {
          return Response.json(
            { message: "No contracts found", status: 404 },
            { status: 404 },
          );
        }
        if (url.includes("/types.json"))
          return Response.json({ decisionTypes: [] });
        return Response.json({
          info: {
            query: searchParams.get("q"),
            page: 0,
            size: 100,
            actualSize: 0,
            total: 0,
          },
          decisions: [],
        });
      },
    }),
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

function text(result: { content?: unknown }): string {
  const [first] = (result.content ?? []) as { text?: string }[];
  return first?.text ?? "";
}

/** GEMI with these records, in this order, under the company's tax ID. */
function withRecords(...records: [name: string, status: string][]) {
  return connect(async (url, init) => {
    const response = await fakeGemi(url, init);
    if (!new URL(url).searchParams.has("afm")) return response;
    const found = (await response.json()) as { searchResults: object[] };
    found.searchResults = records.map(([coNameEl, descr], index) => ({
      ...found.searchResults[0],
      arGemi: String((index + 1) * 1000),
      coNameEl,
      status: { id: 1, descr },
    }));
    return Response.json(found);
  });
}

describe("a tax ID on several GEMI records", () => {
  const overview = async (...records: [string, string][]) =>
    (await withRecords(...records)).callTool({
      name: "company_overview",
      arguments: { afm: FAKE_GEMI_AFM },
    });

  it("shows the active one, though a closed one comes first", async () => {
    const result = await overview(
      ["(ΔΙΑΓΡΑΦΗΚΕ) ΔΟΚΙΜΟΣ ΚΩΝ/ΝΟΣ", "Διαγραφή"],
      ["ΚΩΝΣΤΑΝΤΙΝΟΣ ΔΟΚΙΜΟΣ", "Ενεργή"],
    );
    const { name, register } =
      result.structuredContent as unknown as CompanyOverview;
    expect(name).toBe("ΚΩΝΣΤΑΝΤΙΝΟΣ ΔΟΚΙΜΟΣ");
    expect(register).toMatchObject({ company: { sameAfm: [] } });
  });

  it("names a closed one of another name", async () => {
    const result = await overview(
      ["ΔΟΚΙΜΟΣ ΚΑΙ ΣΙΑ ΟΕ", "Ενεργή"],
      ["ΥΠΟΔΕΙΓΜΑ ΕΕ", "Διαγραφή"],
    );
    expect(text(result)).toContain(
      "GEMI also has this tax ID on ΥΠΟΔΕΙΓΜΑ ΕΕ (Διαγραφή)",
    );
  });

  it("gives no one the payments when several active ones have it", async () => {
    const result = await overview(
      ["ΔΟΚΙΜΟΣ ΚΑΙ ΣΙΑ ΟΕ", "Ενεργή"],
      ["ΥΠΟΔΕΙΓΜΑ ΕΕ", "Ενεργή"],
    );
    expect(result.isError).toBe(true);
    expect(text(result)).toContain("2 active companies of different names");
  });
});

describe("the GEMI register in a company overview", () => {
  it("says when GEMI kept the filings back, and asks again next time", async () => {
    let down = true;
    const client = await connect(async (url, init) =>
      down && url.includes("/documents")
        ? new Response("", { status: 503 })
        : fakeGemi(url, init),
    );
    const overview = () =>
      client.callTool({
        name: "company_overview",
        arguments: { afm: FAKE_GEMI_AFM },
      });

    expect(text(await overview())).toContain(
      "GEMI did not give the company's filings (GEMI answered HTTP 503)",
    );
    down = false;
    expect(text(await overview())).toContain("Financial statements filed");
  });

  it("carries names, capital, people, branches and filings", async () => {
    const client = await connect();

    const result = await client.callTool({
      name: "company_overview",
      arguments: { afm: FAKE_GEMI_AFM },
    });

    const overview = result.structuredContent as unknown as CompanyOverview;
    expect(overview.register.status).toBe("found");
    if (overview.register.status !== "found") return;
    const { company } = overview.register;
    expect(company).toMatchObject({
      arGemi: 143321901000,
      otherNames: [
        "SKROUTZ SOCIETE ANONYME INTERNET SERVICES",
        "ΣΚΡΟΥΤΖ Α.Ε",
        "SKROUTZ SA",
      ],
      statusSince: "2017-08-02",
      municipality: "ΝΕΑΣ ΙΩΝΙΑΣ",
      branches: [143321901001],
      capital: [
        // Intl puts a no-break space before the euro sign.
        { label: "Κεφάλαιο", value: "62.820,00\u00a0€" },
        {
          label: "Μετοχές (Ονομαστικές, Κοινές)",
          value: "62.820 των 1,00\u00a0€",
        },
      ],
    });
    // Current roles first, a board's term end date included, then former.
    expect(
      company.people.map((person) => [
        person.representation,
        person.until,
        person.current,
        person.share,
      ]),
    ).toEqual([
      ["alone", "2029-06-30", true, null],
      ["jointly", "2029-06-30", true, null],
      [null, "2024-06-30", false, null],
    ]);
    // Newest filing first, founding documents last.
    expect(company.filings.map((filing) => filing.date)).toEqual([
      "2025-07-02",
      "2024-06-30",
      null,
    ]);
    expect(text(result)).toContain("Also known as: SKROUTZ SOCIETE");
    // The year before the meeting that approved them.
    expect(company.statements).toEqual([
      {
        year: 2024,
        date: "2025-07-02",
        kak: "5212345",
        url: "https://example.com/statements.pdf",
      },
    ]);
    expect(text(result)).toContain(
      "Financial statements filed: 2024, ΚΑΚ 5212345.",
    );
    expect(text(result)).toContain("Branches: 1.");
    expect(text(result)).toContain("Latest GEMI filings: 2025-07-02");
  });

  it("loads branches for the widget only", async () => {
    const client = await connect();

    const { tools } = await client.listTools();
    const tool = tools.find((entry) => entry.name === "company_branches");
    expect(tool?._meta).toMatchObject({ ui: { visibility: ["app"] } });

    const result = await client.callTool({
      name: "company_branches",
      arguments: { arGemi: [143321901001] },
    });
    const { branches } = result.structuredContent as { branches: Branch[] };
    expect(branches).toEqual([
      {
        arGemi: 143321901001,
        name: "ΣΚΡΟΥΤΖ Α.Ε. - ΥΠΟΚΑΤΑΣΤΗΜΑ ΘΕΣΣΑΛΟΝΙΚΗΣ",
        address: "ΤΣΙΜΙΣΚΗ 1, 54624 ΘΕΣΣΑΛΟΝΙΚΗ",
        municipality: "ΘΕΣΣΑΛΟΝΙΚΗΣ",
        status: "Ενεργή",
      },
    ]);
  });

  it("searches GEMI by name once a key is set", async () => {
    const client = await connect();

    const result = await client.callTool({
      name: "find_company",
      arguments: { name: "σκρουτζ" },
    });

    expect(text(result)).toContain("Matches from the GEMI register");
    expect(text(result)).toContain(`ΑΦΜ ${FAKE_GEMI_AFM}`);
  });
});

describe("registerWithin", () => {
  it("goes on without GEMI when it does not answer in time", async () => {
    let answered = false;
    const sources = createSources({
      gemiApiKey: "test",
      // Slower than the deadline, as an overloaded GEMI is.
      fetch: async (url, init) => {
        await new Promise((resolve) => setTimeout(resolve, 200));
        answered = true;
        return fakeGemi(url, init);
      },
    });

    const started = Date.now();
    const section = await registerWithin(sources, FAKE_GEMI_AFM, 50);

    expect(section).toEqual({
      status: "error",
      message: "GEMI did not answer within 0.05 seconds",
    });
    expect(Date.now() - started).toBeLessThan(150);
    // Not cancelled: the answer still arrives, for the cache.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(answered).toBe(true);
  });
});

describe("titledAsAmendment", () => {
  it("spots contracts whose title says they change an earlier one", () => {
    for (const title of [
      "3η ΤΡΟΠΟΠ.ΤΗΣ ΥΠ' ΑΡΙΘΜ. 12/2024 ΣΥΜΒΑΣΗΣ",
      "Τροπ της Σύμβ για τη συντήρηση",
      "1η Τροποποίηση σύμβασης καθαριότητας",
      "Παράταση σύμβασης φύλαξης",
      "ΥΠΟΚΑΤΑΣΤΑΣΗ ΑΝΑΔΟΧΟΥ ΤΟΥ ΕΡΓΟΥ",
      "Σ.Σ.Ε. Νο 2 του έργου",
    ]) {
      expect(titledAsAmendment(title), title).toBe(true);
    }
  });

  it("leaves new contracts alone, options included", () => {
    for (const title of [
      "Υπηρεσία κινητής τηλεφωνίας με δικαίωμα προαίρεσης",
      "Προμήθεια τροφίμων",
      "ΤΡΟΠΑΙΟΥΧΟΣ ΑΘΛΗΤΙΚΟΣ ΣΥΛΛΟΓΟΣ",
    ]) {
      expect(titledAsAmendment(title), title).toBe(false);
    }
  });
});
