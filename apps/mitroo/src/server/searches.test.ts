// The two searches of KIMDIS and Diavgeia, called as a client calls them.

import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vite-plus/test";
import { describeContracts, findContracts } from "./contracts";
import { createMitrooServer } from "./server";
import { createSources } from "./sources";
import { fold } from "./text";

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
  extra: {
    title?: string;
    cancelled?: boolean;
    amendPreviousAuction?: boolean;
    objectDetailsList?: ReturnType<typeof item>[];
    contractingDataDetails?: {
      contractingMembersDataList: { vatNumber: string; name: string }[];
    };
  } = {},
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
    objectDetailsList: [] as ReturnType<typeof item>[],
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
  busy = false,
  decisions = [],
}: {
  awards?: Record<string, ReturnType<typeof award>[]>;
  busy?: boolean;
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
        if (busy) return new Response("", { status: 429 });
        const { title = "", cpvItems } = body as {
          title?: string;
          cpvItems?: string[];
        };
        // As KIMDIS: one run of letters, and codes with their check digit.
        const content = (awards[body.dateFrom!] ?? []).filter(
          (found) =>
            fold(found.title).includes(fold(title)) &&
            (!cpvItems ||
              found.objectDetailsList.some(({ cpvs }) =>
                cpvs.some(({ key }) => cpvItems.includes(key)),
              )),
        );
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

  it("gives no tax ID to a contractor filed under a filler", async () => {
    const { call } = await connect({
      awards: {
        "2026-10-01": [
          award(2, "2026-10-20T10:00:00", 100, {
            contractingDataDetails: {
              contractingMembersDataList: [
                { vatNumber: "000000000", name: "ΔΟΚΙΜΑΣΤΙΚΗ ΔΥΟ ΑΕ" },
              ],
            },
          }),
          FUEL,
        ],
      },
    });
    const text = await call("search_contracts", { body: "Δήμος Δοκιμής" });
    expect(text).toContain("to ΔΟΚΙΜΑΣΤΙΚΗ ΔΥΟ ΑΕ,");
    expect(text).toContain("to ΔΟΚΙΜΑΣΤΙΚΗ ΕΝΑ ΑΕ (ΑΦΜ 094000001)");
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

  it("finds the words of a title in any form and order", async () => {
    const { call } = await connect({
      awards: {
        "2026-10-01": [
          award(1, "2026-10-20T10:00:00", 100, {
            title: "Απόφαση προμήθειας υγρών καυσίμων",
          }),
          award(2, "2026-10-21T10:00:00", 100, {
            title: "Προμήθεια γραφικής ύλης",
          }),
          award(3, "2026-10-22T10:00:00", 100, { title: "ΚΑΥΣΙΜΑ ΣΤΟΛΟΥ" }),
        ],
      },
    });
    expect(await call("search_contracts", { subject: "καύσιμα" })).toContain(
      "2 award decisions",
    );
    expect(
      await call("search_contracts", { subject: "καύσιμα προμήθεια" }),
    ).toContain("1 award decision about");
  });

  it("takes a CPV code without its check digit, or with a wrong one", async () => {
    const { call } = await connect({ awards: { "2026-10-01": [FUEL] } });
    for (const code of ["09134100", "09134100-8", "09134100-1"]) {
      expect(await call("search_contracts", { cpv: [code] })).toContain(
        FUEL.referenceNumber,
      );
    }
  });

  it("answers with what it read when KIMDIS takes too long", async () => {
    let clock = 0;
    const sources = createSources({
      fetch: async () => {
        clock += 15_000;
        return Response.json({
          content: [award(clock, "2026-10-20T10:00:00", 100)],
          totalElements: 500,
          totalPages: 10,
          number: 0,
          size: 50,
          last: false,
        });
      },
    });
    const search = await findContracts(
      sources,
      {
        kind: "awards",
        body: null,
        contractor: null,
        subject: "καύσιμα",
        period: { from: "2026-10-01", to: "2026-12-31", year: null },
      },
      undefined,
      () => clock,
    );
    expect(search).toMatchObject({ read: 3, listed: 500, complete: false });
    expect(describeContracts(search)).toContain("Only part was read");
  });

  it("says so when KIMDIS keeps refusing", async () => {
    const { call } = await connect({ busy: true });
    expect(await call("search_contracts", { uid: "6320" })).toBe(
      "KIMDIS is getting too many requests to answer right now. Ask again in a minute.",
    );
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
