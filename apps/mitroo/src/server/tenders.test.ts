import { Client } from "@modelcontextprotocol/client";
import {
  EXTENSION_ID,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vite-plus/test";
import type { TenderSearch } from "../shared/tenders";
import { createMitrooServer } from "./server";
import { createSources } from "./sources";
import { athensToIso } from "./tenders";

// 4 November 2026, 14:00 in Athens (UTC+2 in winter).
const NOW = new Date("2026-11-04T12:00:00Z");

function notice(
  referenceNumber: string,
  finalSubmissionDate: string,
  extra: Record<string, unknown> = {},
) {
  return {
    referenceNumber,
    title: `ΥΠΗΡΕΣΙΕΣ ΚΑΘΑΡΙΣΜΟΥ ${referenceNumber}`,
    finalSubmissionDate,
    organization: { key: "1", value: "ΔΗΜΟΣ ΔΟΚΙΜΗΣ" },
    nutsCode: { key: "EL434", value: "Χανιά" },
    totalCostWithoutVAT: 10_000,
    objectDetails: [
      { cpvs: [{ key: "90910000-9", value: "Υπηρεσίες καθαρισμού" }] },
    ],
    ...extra,
  };
}

const NOTICES = [
  notice("26PROC000000003", "2026-11-20T10:00:00", {
    noticeType: { key: "2", value: "Διακήρυξη" },
    submissionDate: "2026-11-02T10:00:00",
  }),
  // The same tender's short notice: same body, deadline and value.
  notice("26PROC000000006", "2026-11-20T10:00:00", {
    noticeType: { key: "1", value: "Προκήρυξη" },
    submissionDate: "2026-11-02T09:00:00",
  }),
  notice("26PROC000000007", "2026-11-15T12:00:00", {
    typeOfProcedure: { key: "4", value: "Απευθείας ανάθεση" },
  }),
  notice("26PROC000000001", "2026-11-06T12:00:00"),
  // Closed earlier today, though KIMDIS still lists it for today.
  notice("26PROC000000002", "2026-11-04T10:00:00"),
  notice("26PROC000000004", "2026-11-10T12:00:00", { cancelled: true }),
  notice("26PROC000000005", "2026-11-12T12:00:00", {
    nutsCode: { key: "EL303", value: "Κεντρικός Τομέας Αθηνών" },
  }),
];

async function connect({ last = true } = {}) {
  const requests: Record<string, unknown>[] = [];
  const server = createMitrooServer({
    sources: createSources({
      fetch: async (_url, init) => {
        requests.push(JSON.parse(String(init?.body)));
        return Response.json({
          content: NOTICES,
          totalElements: NOTICES.length,
          totalPages: 1,
          number: 0,
          size: 50,
          last,
        });
      },
    }),
    widgetHtml: async () => "",
    today: () => NOW,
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
  return { client, requests };
}

describe("open_tenders", () => {
  it("lists tenders still open, closing soonest first", async () => {
    const { client, requests } = await connect();

    const result = await client.callTool({
      name: "open_tenders",
      arguments: { keywords: "καθαρισμ", region: "Κρήτη" },
    });

    const search = result.structuredContent as unknown as TenderSearch;
    expect(search.items.map((item) => item.referenceNumber)).toEqual([
      "26PROC000000001",
      "26PROC000000007",
      "26PROC000000003",
    ]);
    expect(search.items[0]).toMatchObject({
      deadline: "2026-11-06T10:00:00.000Z",
      cpv: [{ code: "90910000-9" }],
      restricted: false,
    });
    // A direct award is marked; a tender filed twice shows once.
    expect(search.items[1]).toMatchObject({ restricted: true });
    expect(search.items[2]).toMatchObject({
      alsoFiledAs: ["26PROC000000006"],
    });
    // Whole days, so the request repeats all day and the cache answers it.
    expect(requests[0]).toMatchObject({
      title: "καθαρισμ",
      finalDateFrom: "2026-11-04 00:00",
      finalDateTo: "2026-12-04 23:59",
    });
    const [text] = result.content as { text: string }[];
    expect(text?.text).toMatch(/^3 open KIMDIS tenders/);
    expect(text?.text).toContain("perhaps only for invited firms");
    expect(text?.text).toContain("also filed as 26PROC000000006");
  });

  it.each([
    ["EL43", 3],
    ["Περιφέρεια Κρήτης", 3],
    ["Χανίων", 3],
    ["EL30", 1],
    ["Αττικής", 1],
    ["Ηράκλειο", 0],
  ])("finds the tenders of %s", async (region, count) => {
    const { client } = await connect();
    const result = await client.callTool({
      name: "open_tenders",
      arguments: { keywords: "καθαρισμ", region },
    });
    const search = result.structuredContent as unknown as TenderSearch;
    expect(search.items).toHaveLength(count);
  });

  it("says when it found nothing but did not read them all", async () => {
    const { client } = await connect({ last: false });
    const result = await client.callTool({
      name: "open_tenders",
      arguments: { keywords: "καθαρισμ", region: "Ήπειρος" },
    });
    const [text] = result.content as { text: string }[];
    expect(text?.text).toContain("No open KIMDIS tenders");
    expect(text?.text).toContain("before the region was applied");
  });

  it("refuses a value range that holds nothing", async () => {
    const { client } = await connect();
    const result = await client.callTool({
      name: "open_tenders",
      arguments: { keywords: "καθαρισμ", minValue: 2, maxValue: 1 },
    });
    expect(result.isError).toBe(true);
  });

  it("asks for keywords or CPV codes instead of listing everything", async () => {
    const { client, requests } = await connect();

    const result = await client.callTool({
      name: "open_tenders",
      arguments: { region: "Κρήτη" },
    });

    expect(result.isError).toBe(true);
    expect(requests).toHaveLength(0);
  });
});

describe("athensToIso", () => {
  it("reads KIMDIS deadlines as Athens time, summer and winter", () => {
    expect(athensToIso("2026-11-06T12:00:00")).toBe("2026-11-06T10:00:00.000Z");
    expect(athensToIso("2026-07-01T12:00:00")).toBe("2026-07-01T09:00:00.000Z");
  });
});
