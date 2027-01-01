import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import {
  createMcpHandler,
  InMemoryTransport,
} from "@modelcontextprotocol/server";
import {
  EXTENSION_ID,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { describe, expect, it } from "vite-plus/test";
import { GEMI_KEY_URL } from "../shared/gemi-key";
import type { CompanyOverview } from "../shared/overview";
import { WIDGET_URI } from "../shared/widget";
import { fakeAade } from "./fake-aade";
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
  status = "PUBLISHED",
) {
  return {
    ada,
    subject: `Απόφαση ${ada}`,
    issueDate: Date.parse(`${issued}T00:00:00Z`),
    organizationId: "99206913",
    decisionTypeId: type,
    status,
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
  // Withdrawn by its body: listed, but in no total.
  decision("ΑΔΑ-3", "Β.2.2", "2026-08-15", [[COMPANY, 1000]], "REVOKED"),
  // Before the last 12 months, though inside a quarter that is read.
  decision("ΑΔΑ-4", "Β.2.2", "2025-10-10", [[COMPANY, 7]]),
  // Names no payer: the issuing body pays, named from the list of bodies.
  {
    ...decision("ΑΔΑ-5", "Β.2.2", "2026-09-15", [[COMPANY, 50]]),
    extraFieldValues: {
      sponsor: [
        {
          sponsorAFMName: COMPANY,
          expenseAmount: { amount: 50, currency: "EUR" },
          cpv: "30200000-1",
        },
      ],
    },
  },
];

const CONTRACT = {
  referenceNumber: "26SYMV000000001",
  title: "Προμήθεια υπολογιστών",
  submissionDate: "2026-10-02T10:00:00",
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

/** One the company signed alone. */
const SOLE = {
  ...CONTRACT,
  referenceNumber: "26SYMV000000002",
  title: "Συντήρηση δικτύου",
  totalCostWithoutVAT: 800,
  contractingDataDetails: {
    contractingMembersDataList: [
      { vatNumber: AFM, name: COMPANY.name, greekVatNumber: true },
    ],
  },
};

/**
 * An amendment of an older contract, restating its whole value, whose
 * authority typed another firm's name against the company's tax ID.
 */
const AMENDMENT = {
  ...SOLE,
  referenceNumber: "26SYMV000000003",
  title: "1η τροποποίηση σύμβασης συντήρησης",
  prevReferenceNo: "25SYMV000000009",
  totalCostWithoutVAT: 5000,
  contractingDataDetails: {
    contractingMembersDataList: [
      { vatNumber: AFM, name: "ΑΛΛΗ ΔΟΚΙΜΑΣΤΙΚΗ Ο.Ε.", greekVatNumber: true },
    ],
  },
};

/** Requests the fake registers have answered, by host. */
const requests = new Map<string, number>();

/** Answers like KIMDIS, Diavgeia and ΑΑΔΕ, filtering by the dates asked for. */
async function fakeFetch(url: string, init?: RequestInit): Promise<Response> {
  const { hostname, pathname, searchParams } = new URL(url);
  requests.set(hostname, (requests.get(hostname) ?? 0) + 1);
  if (hostname === "www.aade.gr") return fakeAade(url);
  if (hostname === "cerpp.eprocurement.gov.gr") {
    const criteria = JSON.parse(String(init?.body)) as Record<string, string>;
    const day = CONTRACT.submissionDate.slice(0, 10);
    // Any name search returns the joint contract; the server filters partners.
    const match =
      (criteria.vatNumber === AFM &&
        (!criteria.dateFrom || criteria.dateFrom <= day) &&
        (!criteria.dateTo || day <= criteria.dateTo)) ||
      criteria.contractorName !== undefined;
    if (!match) {
      return Response.json(
        { message: "No contracts found for the given criteria", status: 404 },
        { status: 404 },
      );
    }
    return Response.json({
      // The misnamed one first, as KIMDIS may list it.
      content: [AMENDMENT, CONTRACT, SOLE],
      totalElements: 3,
      totalPages: 1,
      number: 0,
      size: 50,
      last: true,
    });
  }
  if (pathname.endsWith("/organizations.json")) {
    return Response.json({
      organizations: [
        { uid: "99206913", label: PAYER.name, vatNumber: PAYER.afm },
      ],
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
  const [, from = "", to = ""] =
    /DT\((\d{4}-\d{2}-\d{2})T.* TO DT\((\d{4}-\d{2}-\d{2})T/.exec(q) ?? [];
  const decisions = DECISIONS.filter((entry) => {
    const day = new Date(entry.issueDate).toISOString().slice(0, 10);
    return from <= day && day <= to;
  });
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

type Era = "2025" | "2026-07-28";
type Elicit = (params: {
  message: string;
  requestedSchema: unknown;
}) => MaybePromise<
  { action: "accept"; content: Record<string, string> } | { action: "decline" }
>;
type MaybePromise<T> = T | Promise<T>;

function buildServer(heartbeatMs?: number) {
  return createMitrooServer({
    sources: createSources({ fetch: fakeFetch }),
    widgetHtml: async () => "<!doctype html><title>widget</title>",
    today: () => new Date("2026-11-04T12:00:00Z"),
    heartbeatMs,
  });
}

/**
 * Connects a client of either protocol era. A 2025 client gets a stateful
 * in-memory connection, like stdio; `http` puts it behind the stateless HTTP
 * handler instead. A 2026-07-28 client always goes through the HTTP handler,
 * the SDK's only entry for that era without a socket. With `elicit` the
 * client declares form elicitation and answers with it; `widgets` declares
 * MCP Apps support.
 */
async function connect({
  era = "2025",
  http = era !== "2025",
  elicit,
  widgets = true,
  heartbeatMs,
}: {
  era?: Era;
  http?: boolean;
  elicit?: Elicit;
  widgets?: boolean;
  heartbeatMs?: number;
} = {}) {
  const client = new Client(
    { name: "test", version: "0.0.0" },
    {
      capabilities: {
        ...(widgets && {
          extensions: { [EXTENSION_ID]: { mimeTypes: [RESOURCE_MIME_TYPE] } },
        }),
        ...(elicit && { elicitation: { form: {} } }),
      },
      ...(era === "2025" ? {} : { versionNegotiation: { mode: { pin: era } } }),
    },
  );
  if (elicit) {
    client.setRequestHandler("elicitation/create", async (request) =>
      elicit(request.params as Parameters<Elicit>[0]),
    );
  }
  if (http) {
    const handler = createMcpHandler(() => buildServer(heartbeatMs));
    await client.connect(
      new StreamableHTTPClientTransport(new URL("http://test.local/mcp"), {
        fetch: (url, init) => handler.fetch(new Request(url, init)),
      }),
    );
  } else {
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await buildServer(heartbeatMs).connect(serverTransport);
    await client.connect(clientTransport);
  }
  return client;
}

function text(result: { content?: unknown }): string {
  const [first] = (result.content ?? []) as { type: string; text?: string }[];
  return first?.text ?? "";
}

describe("mitroo MCP server", () => {
  it("links browsable tools to the widget and serves it", async () => {
    const client = await connect();

    const { tools } = await client.listTools();
    const overview = tools.find((tool) => tool.name === "company_overview");
    expect(overview?._meta).toMatchObject({ ui: { resourceUri: WIDGET_URI } });
    // A lookup step for the model gets no widget.
    const search = tools.find((tool) => tool.name === "find_company");
    expect(search?._meta?.ui).toBeUndefined();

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
      // Each contract once: the amendment is listed, not added, and the
      // joint contract's value is kept apart from what it signed alone.
      contracts: {
        status: "ok",
        total: 3,
        contracts: 2,
        amendments: 1,
        valueWithoutVat: 800,
        jointValueWithoutVat: 1200,
      },
      payments: {
        status: "ok",
        total: 4,
        paid: 150,
        revoked: 1,
        // The unnamed payer is the same body, so one entry, not two.
        topPayers: [{ afm: PAYER.afm, amount: 150, count: 2 }],
      },
      debts: { status: "not-listed", asOf: "2025-06-24" },
    });
    expect(text(result)).toContain("This does not mean it has no debts");
    expect(text(result)).toContain(
      "KIMDIS contracts: 2, worth 800,00\u00a0€ before VAT signed alone, plus 1 signed with other contractors worth 1.200,00\u00a0€ in all, which KIMDIS does not split. Also 1 amendment to a contract, not counted",
    );
    // Ids the document tools take, so the model can open what it reads of.
    expect(text(result)).toContain("ΑΔΑΜ 26SYMV000000001");
    expect(text(result)).toContain("(ΑΔΑ ΑΔΑ-1)");
    expect(overview.payments).toMatchObject({
      items: [
        { ada: "ΑΔΑ-1" },
        { ada: "ΑΔΑ-5", payer: PAYER.name },
        { ada: "ΑΔΑ-2" },
        { ada: "ΑΔΑ-3", revoked: true },
      ],
    });
    expect(Date.parse(overview.asOf)).not.toBeNaN();
    expect(text(result)).toMatch(/Data as of .* \(Athens time\)/);
    expect(text(result)).toContain("1 revoked decisions are left out");
    expect(text(result)).toContain("no GEMI API key");
    expect(text(result)).toContain(GEMI_KEY_URL);
    expect(text(result)).toContain("ΟΡΙΣΤΙΚΟΠΟΙΗΣΗ ΠΛΗΡΩΜΗΣ (Β.2.2): 2");
  });

  it("leaves the widget's data out for hosts without widgets", async () => {
    const client = await connect({ widgets: false });

    const result = await client.callTool({
      name: "company_overview",
      arguments: { afm: AFM },
    });

    expect(result.structuredContent).toBeUndefined();
    expect(text(result)).toContain("ΟΡΙΣΤΙΚΟΠΟΙΗΣΗ ΠΛΗΡΩΜΗΣ (Β.2.2): 2");
  });

  it("reports progress as each register finishes", async () => {
    const client = await connect();
    const steps: string[] = [];

    await client.callTool(
      { name: "company_overview", arguments: { afm: OTHER.afm } },
      { onprogress: (update) => steps.push(update.message ?? "") },
    );

    expect(steps.sort()).toEqual([
      "Diavgeia read",
      "GEMI read",
      "KIMDIS read",
      "ΑΑΔΕ read",
    ]);
  });

  it("fetches everything again when asked to refresh", async () => {
    const client = await connect();
    const lookup = (refresh: boolean) =>
      client.callTool({
        name: "company_overview",
        arguments: { afm: AFM, refresh },
      });

    await lookup(false);
    const before = requests.get("diavgeia.gov.gr") ?? 0;
    await lookup(true);

    expect(requests.get("diavgeia.gov.gr")).toBeGreaterThan(before);
  });

  it("serves a repeat lookup from the cache", async () => {
    const client = await connect();
    const lookup = () =>
      client.callTool({ name: "company_overview", arguments: { afm: AFM } });

    await lookup();
    const before = new Map(requests);
    const again = await lookup();

    expect(requests).toEqual(before);
    expect(again.structuredContent).toMatchObject({ afm: AFM });
  });

  it("compares companies side by side", async () => {
    const client = await connect();

    const result = await client.callTool({
      name: "compare_companies",
      arguments: { afms: [AFM, OTHER.afm] },
    });

    expect(result.structuredContent).toMatchObject({
      view: "compare",
      companies: [
        {
          afm: AFM,
          name: COMPANY.name,
          contracts: {
            count: 2,
            valueWithoutVat: 800,
            // Both contracts, not the amendment.
            topAuthority: { name: "ΔΟΚΙΜΑΣΤΙΚΟΣ ΦΟΡΕΑΣ", value: 2000 },
          },
          payments: { paid: 150, count: 2, revoked: 1 },
        },
        { afm: OTHER.afm, contracts: { count: 0 } },
      ],
    });
    expect(text(result)).toContain(`(ΑΦΜ ${OTHER.afm})`);
  });

  it("needs two different valid tax IDs to compare", async () => {
    const client = await connect();
    const compare = (afms: string[]) =>
      client.callTool({ name: "compare_companies", arguments: { afms } });

    expect(text(await compare([AFM, "800863971"]))).toMatch(/Not valid/);
    expect(text(await compare([AFM, AFM]))).toMatch(/two different/);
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

  it("gives no company the payments filed under a filler tax ID", async () => {
    const client = await connect();
    const result = await client.callTool({
      name: "company_overview",
      arguments: { afm: "099999999" },
    });
    expect(result.isError).toBe(true);
    expect(text(result)).toMatch(/no one's tax ID/);
  });

  it("takes a tax ID given as the name", async () => {
    const client = await connect();
    const result = await client.callTool({
      name: "company_overview",
      arguments: { name: AFM },
    });
    expect(result.structuredContent).toMatchObject({ afm: AFM });
  });

  it("finds companies among KIMDIS contractors without a GEMI key", async () => {
    const client = await connect();

    const result = await client.callTool({
      name: "find_company",
      arguments: { name: "δοκιμαστική" },
    });

    expect(text(result)).toContain(`ΑΦΜ ${AFM}`);
    expect(text(result)).not.toContain(OTHER.afm);
    expect(result.structuredContent).toBeUndefined();
    expect(text(result)).toContain(GEMI_KEY_URL);
  });

  describe.each<Era>(["2025", "2026-07-28"])(
    "picking among several matches on the %s protocol",
    (era) => {
      it("asks the person which company they mean", async () => {
        const asked: Parameters<Elicit>[0][] = [];
        const client = await connect({
          era,
          elicit: (params) => {
            asked.push(params);
            return { action: "accept", content: { afm: OTHER.afm } };
          },
        });

        const result = await client.callTool({
          name: "company_overview",
          arguments: { name: "εταιρεία" },
        });

        expect(asked).toHaveLength(1);
        expect(asked[0]?.message).toMatch(/Several companies match/);
        expect(JSON.stringify(asked[0]?.requestedSchema)).toContain(
          `${OTHER.name} (ΑΦΜ ${OTHER.afm})`,
        );
        expect(result.structuredContent).toMatchObject({
          view: "company",
          afm: OTHER.afm,
        });
      });

      it("hands the list back when the person declines", async () => {
        const client = await connect({
          era,
          elicit: () => ({ action: "decline" }),
        });

        const result = await client.callTool({
          name: "company_overview",
          arguments: { name: "εταιρεία" },
        });

        expect(text(result)).toMatch(/No company was chosen/);
        expect(result.structuredContent).toMatchObject({
          view: "search",
          matches: [{ afm: AFM }, { afm: OTHER.afm }],
        });
      });
    },
  );

  it("keeps a 2025 call alive while the person takes their time", async () => {
    // The person answers after 600 ms; the client gives up after 200 ms of
    // silence unless it hears progress, as many clients do after a minute.
    const client = await connect({
      heartbeatMs: 50,
      elicit: async () => {
        await new Promise((resolve) => setTimeout(resolve, 600));
        return { action: "accept", content: { afm: OTHER.afm } };
      },
    });
    const heard: string[] = [];

    const result = await client.callTool(
      { name: "company_overview", arguments: { name: "εταιρεία" } },
      {
        timeout: 200,
        resetTimeoutOnProgress: true,
        onprogress: (update) => heard.push(update.message ?? ""),
      },
    );

    expect(result.structuredContent).toMatchObject({
      view: "company",
      afm: OTHER.afm,
    });
    expect(heard).toContain("Waiting for the person to pick a company");
  });

  it("refuses a picked tax ID that was not among the matches", async () => {
    const client = await connect({
      elicit: () => ({ action: "accept", content: { afm: PAYER.afm } }),
    });

    const result = await client.callTool({
      name: "company_overview",
      arguments: { name: "εταιρεία" },
    });

    expect(result.structuredContent).toMatchObject({ view: "search" });
  });

  it("hands the list back on stateless 2025 HTTP, which cannot ask", async () => {
    // Without a session the server has no way to send the form request.
    const client = await connect({
      http: true,
      elicit: () => {
        throw new Error("should not ask");
      },
    });

    const result = await client.callTool({
      name: "company_overview",
      arguments: { name: "εταιρεία" },
    });

    expect(text(result)).toMatch(/Ask the person which one they mean/);
  });

  it("asks the model to ask when the client cannot show a form", async () => {
    const client = await connect();

    const result = await client.callTool({
      name: "company_overview",
      arguments: { name: "εταιρεία" },
    });

    expect(text(result)).toMatch(/Ask the person which one they mean/);
    expect(result.structuredContent).toMatchObject({ view: "search" });
  });

  it("goes straight to the overview when one company matches", async () => {
    const client = await connect({
      elicit: () => {
        throw new Error("should not ask");
      },
    });

    const result = await client.callTool({
      name: "company_overview",
      arguments: { name: "δοκιμαστική" },
    });

    expect(result.structuredContent).toMatchObject({
      view: "company",
      afm: AFM,
    });
  });

  it("tells clients how to use the tools and offers a due diligence prompt", async () => {
    const client = await connect();

    expect(client.getInstructions()).toMatch(/only this company's share/);
    const prompt = await client.getPrompt({
      name: "due_diligence",
      arguments: { company: AFM },
    });
    expect(prompt.messages[0]?.content).toMatchObject({
      text: expect.stringContaining(`Greek company "${AFM}"`),
    });
  });
});
