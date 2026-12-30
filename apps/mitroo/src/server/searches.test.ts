// The two searches of KIMDIS and Diavgeia, called as a client calls them.

import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vite-plus/test";
import { createMitrooServer } from "./server";
import { createSources } from "./sources";

const NOW = new Date("2026-11-04T12:00:00Z");

const BODIES = {
  organizations: [
    { uid: "6320", label: "ΔΗΜΟΣ ΔΟΚΙΜΗΣ", vatNumber: "090000045" },
    { uid: "6321", label: "ΝΟΣΟΚΟΜΕΙΟ ΔΟΚΙΜΗΣ" },
  ],
};

const TYPES = {
  decisionTypes: [
    { uid: "Δ.1", label: "ΑΝΑΘΕΣΗ ΕΡΓΩΝ" },
    { uid: "Β.1.1", label: "ΕΓΚΡΙΣΗ ΠΡΟΥΠΟΛΟΓΙΣΜΟΥ" },
  ],
};

function award(
  number: number,
  submissionDate: string,
  amount: number,
  extra: Record<string, unknown> = {},
) {
  return {
    referenceNumber: `26AWRD${String(number).padStart(9, "0")}`,
    title: "ΑΠΟΦΑΣΗ ΔΗΜΑΡΧΟΥ",
    submissionDate,
    organization: { key: "6320", value: "ΔΗΜΟΣ ΔΟΚΙΜΗΣ" },
    procedureType: { key: "6", value: "Απευθείας ανάθεση" },
    totalCostWithoutVAT: amount,
    contractingDataDetails: {
      contractingMembersDataList: [
        { vatNumber: "094000001", name: "ΔΟΚΙΜΑΣΤΙΚΗ ΕΝΑ ΑΕ" },
      ],
    },
    objectDetailsList: [],
    ...extra,
  };
}

const item = (
  shortDescription: string,
  cpv: string,
  quantity: number,
  costWithoutVAT: number,
) => ({
  shortDescription,
  cpvs: [{ key: cpv, value: "" }],
  quantity,
  type: { key: "LTR", value: "Λίτρο" },
  costWithoutVAT,
});

const FUEL = award(1, "2026-10-20T10:00:00", 40_322.25, {
  objectDetailsList: [
    item("Πετρέλαιο κίνησης", "09134100-8", 50_000, 40_322.25),
  ],
});

/** `awards` by the start of their quarter; `decisions` in one list. */
async function connect({
  awards = {},
  decisions = [],
}: {
  awards?: Record<string, unknown[]>;
  decisions?: { issueDate: number }[];
}) {
  const asked: Record<string, unknown>[] = [];
  const queries: string[] = [];
  const server = createMitrooServer({
    sources: createSources({
      sleep: async () => {},
      fetch: async (address, init) => {
        const url = new URL(address);
        if (url.pathname.endsWith("/organizations.json")) {
          return Response.json(BODIES);
        }
        if (url.pathname.endsWith("/types.json")) return Response.json(TYPES);
        if (url.hostname === "diavgeia.gov.gr") {
          const query = url.searchParams.get("q")!;
          queries.push(query);
          const [, from, to] = /\[DT\((.+?)T.*DT\((.+?)T/.exec(query)!;
          const page = Number(url.searchParams.get("page"));
          const size = Number(url.searchParams.get("size"));
          const found = decisions.filter(({ issueDate }) => {
            const day = new Date(issueDate).toISOString().slice(0, 10);
            return day >= from! && day <= to!;
          });
          const shown = found.slice(page * size, (page + 1) * size);
          return Response.json({
            info: {
              query,
              page,
              size,
              actualSize: shown.length,
              total: found.length,
            },
            decisions: shown,
          });
        }
        const body = JSON.parse(String(init?.body)) as Record<string, string>;
        asked.push({ ...body, path: url.pathname.split("/").at(-1) });
        const content = awards[body.dateFrom!] ?? [];
        return Response.json({
          content,
          totalElements: content.length,
          totalPages: 1,
          number: 0,
          size: 50,
          last: true,
        });
      },
    }),
    widgetHtml: async () => "",
    today: () => NOW,
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientTransport);
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    return (result.content as { text: string }[])[0]!.text;
  };
  return { call, asked, queries };
}

describe("search_contracts", () => {
  it("totals a body's direct awards, with what each unit cost", async () => {
    const { call, asked } = await connect({
      awards: {
        "2026-10-01": [
          FUEL,
          award(2, "2026-10-05T10:00:00", 1_000, { cancelled: true }),
          award(3, "2026-10-06T10:00:00", 40_322.25, {
            amendPreviousAuction: true,
          }),
        ],
        "2026-01-01": [award(4, "2026-02-01T10:00:00", 677.75)],
      },
    });
    const text = await call("search_contracts", {
      body: "Δήμος Δοκιμής",
      procedure: "direct_award",
    });
    expect(text).toMatch(/4 award decisions .* worth 41\.000,00\s€/);
    expect(text).toContain("leaves out 1 cancelled and 1 amending another");
    expect(text).toMatch(/50\.000 Λίτρο .* = 0,8064 € each/);
    expect(asked[0]).toMatchObject({
      path: "auction",
      organizations: ["6320"],
      procedureType: "6",
    });
  });

  it("looks for the subject in the items, as titles say little", async () => {
    const { call } = await connect({
      awards: {
        "2026-10-01": [FUEL, award(2, "2026-10-05T10:00:00", 1_000)],
      },
    });
    const text = await call("search_contracts", {
      uid: "6320",
      subject: "πετρελαι κινησ",
    });
    expect(text).toContain("1 award decision of");
    expect(
      await call("search_contracts", { uid: "6320", cpv: ["09000000"] }),
    ).toContain(FUEL.referenceNumber);
  });

  it("filters amounts itself, which KIMDIS gets wrong for awards", async () => {
    const { call, asked } = await connect({
      awards: {
        "2026-10-01": [FUEL, award(2, "2026-10-05T10:00:00", 1_000)],
      },
    });
    const text = await call("search_contracts", {
      uid: "6320",
      minAmount: 20_000,
    });
    expect(text).toContain("1 award decision of");
    expect(asked[0]).not.toHaveProperty("totalCostFrom");
  });

  it("wants something to narrow it down", async () => {
    const { call, asked } = await connect({});
    expect(
      await call("search_contracts", { procedure: "direct_award" }),
    ).toContain("Give a public body");
    expect(asked).toEqual([]);
  });
});

describe("search_decisions", () => {
  const decision = (number: number, day: string, more = {}) => ({
    ada: `${String(number).padStart(4, "0")}ΔΟΚ-ΑΒΓ`,
    subject: `Απόφαση ${number}`,
    issueDate: Date.parse(day),
    organizationId: "6320",
    decisionTypeId: "Δ.1",
    status: "PUBLISHED",
    ...more,
  });

  it("asks for all filters at once, and gives amounts and receivers", async () => {
    const { call, queries } = await connect({
      decisions: [
        decision(1, "2026-10-01", {
          extraFieldValues: {
            awardAmount: { amount: 1_234.5, currency: "EUR" },
            person: [{ afm: "094000001", name: "ΔΟΚΙΜΑΣΤΙΚΗ ΕΝΑ ΑΕ" }],
          },
        }),
      ],
    });
    const text = await call("search_decisions", {
      body: "Δήμος Δοκιμής",
      // Typed with a Latin B.
      types: ["Δ.1", "B.1.1"],
      words: 'καύσιμα" OR',
      inText: true,
    });
    expect(queries[0]).toContain(
      'organizationUid:"6320" AND (decisionTypeUid:"Δ.1" OR decisionTypeUid:"Β.1.1") AND content:"καύσιμα" AND content:"OR"',
    );
    expect(text).toMatch(
      /1\.234,50\s€, to ΔΟΚΙΜΑΣΤΙΚΗ ΕΝΑ ΑΕ \(ΑΦΜ 094000001\): Απόφαση 1/,
    );
  });

  it("gives a grant's amount and who gets it", async () => {
    const { call } = await connect({
      decisions: [
        decision(1, "2026-10-01", {
          decisionTypeId: "Β.4",
          extraFieldValues: {
            amountWithVAT: { amount: 3_000, currency: "EUR" },
            donationGiver: { afm: "090000045", name: "ΔΗΜΟΣ ΔΟΚΙΜΗΣ" },
            donationReceiver: [{ afm: "094000001", name: "ΣΥΛΛΟΓΟΣ ΔΟΚΙΜΗΣ" }],
          },
        }),
      ],
    });
    expect(await call("search_decisions", { uid: "6320" })).toMatch(
      /3\.000,00\s€, to ΣΥΛΛΟΓΟΣ ΔΟΚΙΜΗΣ \(ΑΦΜ 094000001\): Απόφαση 1/,
    );
  });

  it("pages through a year that Diavgeia only gives in parts", async () => {
    const decisions = Array.from({ length: 95 }, (_, index) =>
      decision(
        index,
        // 45 in the latest part of the year and 50 before it.
        index < 45 ? "2026-10-01" : "2026-02-01",
      ),
    );
    const { call } = await connect({ decisions });
    const seen: string[] = [];
    for (const page of [1, 2, 3]) {
      const text = await call("search_decisions", { uid: "6320", page });
      expect(text).toContain("95 Diavgeia decisions");
      seen.push(...(text.match(/\d{4}ΔΟΚ-ΑΒΓ/g) ?? []));
    }
    expect(seen).toEqual(decisions.map(({ ada }) => ada));
  });

  it("lists Diavgeia's types when one does not exist", async () => {
    const { call } = await connect({});
    expect(await call("search_decisions", { types: ["Ω.9"] })).toContain(
      "Β.1.1 ΕΓΚΡΙΣΗ ΠΡΟΥΠΟΛΟΓΙΣΜΟΥ",
    );
  });
});
