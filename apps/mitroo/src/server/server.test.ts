import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vitest";
import type { CompanyOverview } from "../shared/overview";
import { WIDGET_URI } from "../shared/widget";
import { createMitrooServer } from "./server";
import { createSources } from "./sources";

// A made-up company and bodies; no real people appear in these fixtures.
const AFM = "800863970";
const PAYER = { afm: "090055634", name: "ΔΟΚΙΜΑΣΤΙΚΟΣ ΦΟΡΕΑΣ" };
const OTHER = { afm: "094019245", name: "ΑΛΛΗ ΕΤΑΙΡΕΙΑ" };

function decision(
  ada: string,
  type: string,
  issued: string,
  shares: [typeof PAYER, number][],
) {
  return {
    ada,
    subject: `Απόφαση ${ada}`,
    issueDate: Date.parse(`${issued}T00:00:00Z`),
    organizationId: "99206913",
    decisionTypeId: type,
    extraFieldValues: {
      org: PAYER,
      sponsor: shares.map(([party, amount]) => ({
        sponsorAFMName: party,
        expenseAmount: { amount, currency: "EUR" },
        cpv: "30200000-1",
      })),
    },
  };
}

const COMPANY = { afm: AFM, name: "ΔΟΚΙΜΑΣΤΙΚΗ ΑΝΩΝΥΜΗ ΕΤΑΙΡΕΙΑ" };
const DECISIONS = [
  // A payment shared with another company: only our 100 counts.
  decision("ΑΔΑ-1", "Β.2.2", "2026-10-20", [
    [COMPANY, 100],
    [OTHER, 50],
  ]),
  decision("ΑΔΑ-2", "Β.2.1", "2026-09-01", [[COMPANY, 30]]),
];

const CONTRACT = {
  referenceNumber: "26SYMV000000001",
  title: "Προμήθεια υπολογιστών",
  contractSignedDate: "2026-10-01",
  cancelled: false,
  organization: { key: "1", value: "ΔΟΚΙΜΑΣΤΙΚΟΣ ΦΟΡΕΑΣ" },
  procedureType: { key: "1", value: "Απευθείας ανάθεση" },
  totalCostWithoutVAT: 1200,
  contractingDataDetails: {
    contractingMembersDataList: [
      { vatNumber: AFM, name: COMPANY.name, greekVatNumber: true },
      { vatNumber: OTHER.afm, name: OTHER.name, greekVatNumber: true },
    ],
  },
};

/** Answers like KIMDIS and Diavgeia, with data only in October 2026. */
async function fakeFetch(url: string, init?: RequestInit): Promise<Response> {
  const { hostname, pathname, searchParams } = new URL(url);
  if (hostname === "cerpp.eprocurement.gov.gr") {
    const criteria = JSON.parse(String(init?.body)) as Record<string, string>;
    // Any name search returns the joint contract; the server filters partners.
    const match =
      criteria.vatNumber === AFM || criteria.contractorName !== undefined;
    if (!match) {
      return Response.json(
        { message: "No contracts found for the given criteria", status: 404 },
        { status: 404 },
      );
    }
    return Response.json({
      content: [CONTRACT],
      totalElements: 1,
      totalPages: 1,
      number: 0,
      size: 50,
      last: true,
    });
  }
  if (pathname.endsWith("/types.json")) {
    return Response.json({
      decisionTypes: [
        { uid: "Β.2.1", label: "ΕΓΚΡΙΣΗ ΔΑΠΑΝΗΣ" },
        { uid: "Β.2.2", label: "ΟΡΙΣΤΙΚΟΠΟΙΗΣΗ ΠΛΗΡΩΜΗΣ" },
      ],
    });
  }
  const q = searchParams.get("q") ?? "";
  const inWindow = q.includes("DT(2026-05-05T00:00:00)");
  const decisions = inWindow ? DECISIONS : [];
  return Response.json({
    info: {
      query: q,
      page: 0,
      size: 100,
      actualSize: decisions.length,
      total: decisions.length,
    },
    decisions,
  });
}

async function connect() {
  const server = createMitrooServer({
    sources: createSources({ fetch: fakeFetch }),
    widgetHtml: async () => "<!doctype html><title>widget</title>",
    today: () => new Date("2026-11-04T12:00:00Z"),
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientTransport);
  return client;
}

function text(result: { content?: unknown }): string {
  const [first] = (result.content ?? []) as { type: string; text?: string }[];
  return first?.text ?? "";
}

describe("mitroo MCP server", () => {
  it("links both tools to the widget and serves it", async () => {
    const client = await connect();

    const { tools } = await client.listTools();
    const overview = tools.find((tool) => tool.name === "company_overview");
    expect(overview?._meta).toMatchObject({ ui: { resourceUri: WIDGET_URI } });
    const search = tools.find((tool) => tool.name === "find_company");
    expect(search?._meta).toMatchObject({ ui: { resourceUri: WIDGET_URI } });

    const { contents } = await client.readResource({ uri: WIDGET_URI });
    expect(contents[0]).toMatchObject({
      mimeType: "text/html;profile=mcp-app",
      text: expect.stringContaining("<title>widget</title>"),
    });
  });

  it("combines contracts and payments for the widget and the model", async () => {
    const client = await connect();

    const result = await client.callTool({
      name: "company_overview",
      arguments: { afm: AFM },
    });

    const overview = result.structuredContent as unknown as CompanyOverview;
    expect(overview).toMatchObject({
      view: "company",
      name: COMPANY.name,
      period: { from: "2025-11-05", to: "2026-11-04", year: null },
      register: { status: "no-key" },
      contracts: { status: "ok", total: 1, valueWithoutVat: 1200 },
      payments: {
        status: "ok",
        total: 2,
        paid: 100,
        topPayers: [{ afm: PAYER.afm, amount: 100, count: 1 }],
      },
    });
    expect(text(result)).toContain("no GEMI API key");
    expect(text(result)).toContain("ΟΡΙΣΤΙΚΟΠΟΙΗΣΗ ΠΛΗΡΩΜΗΣ (Β.2.2): 1");
  });

  it("rejects a tax ID with a wrong check digit", async () => {
    const client = await connect();

    const result = await client.callTool({
      name: "company_overview",
      arguments: { afm: "800863971" },
    });

    expect(result.isError).toBe(true);
    expect(text(result)).toMatch(/not a valid Greek tax ID/);
  });

  it("finds companies among KIMDIS contractors without a GEMI key", async () => {
    const client = await connect();

    const result = await client.callTool({
      name: "find_company",
      arguments: { name: "δοκιμαστική" },
    });

    expect(text(result)).toContain(`ΑΦΜ ${AFM}`);
    expect(text(result)).not.toContain(OTHER.afm);
    expect(result.structuredContent).toMatchObject({
      view: "search",
      source: "kimdis",
      matches: [{ afm: AFM, name: COMPANY.name }],
    });
  });
});
