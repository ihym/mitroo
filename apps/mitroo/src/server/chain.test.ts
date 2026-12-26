import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vite-plus/test";
import { createMitrooServer } from "./server";
import { createSources } from "./sources";

const ACTS: Record<string, Record<string, unknown>> = {
  "24REQ000000001": {
    submissionDate: "2024-03-19T10:00:00",
    title: "Αίτημα",
    totalCostWithoutVAT: 748_600,
  },
  "24PROC000000002": {
    submissionDate: "2024-03-21T10:00:00",
    title: "Διακήρυξη",
  },
  "25AWRD000000003": {
    submissionDate: "2025-05-30T10:00:00",
    title: "Κατακύρωση",
    totalCostWithoutVAT: 486_590,
  },
  "25SYMV000000004": {
    submissionDate: "2025-06-30T10:00:00",
    title: "Σύμβαση",
    totalCostWithoutVAT: 486_590,
    organization: { key: "1", value: "ΔΟΚΙΜΑΣΤΙΚΟΣ ΦΟΡΕΑΣ" },
    contractingDataDetails: {
      contractingMembersDataList: [
        { vatNumber: "800863970", name: "ΔΟΚΙΜΑΣΤΙΚΗ Α.Ε." },
      ],
    },
  },
  "25SYMV000000005": {
    submissionDate: "2025-12-18T10:00:00",
    title: "Τροποποίηση σύμβασης",
  },
};

async function connect() {
  const server = createMitrooServer({
    sources: createSources({
      // KIMDIS's 500 would otherwise be retried with real backoff.
      sleep: async () => {},
      fetch: async (url, init) => {
        const { pathname } = new URL(url);
        if (pathname.includes("/adamChain/25SYMV000000004")) {
          return Response.json({
            requests: ["24REQ000000001"],
            notices: ["24PROC000000002"],
            auctions: ["25AWRD000000003"],
            contracts: ["25SYMV000000004", "25SYMV000000005*"],
            payments: [],
          });
        }
        if (pathname.includes("/adamChain/")) {
          return Response.json(
            { message: "An unexpected error occurred.", status: 500 },
            { status: 500 },
          );
        }
        const { referenceNumber } = JSON.parse(String(init?.body)) as {
          referenceNumber: string;
        };
        return Response.json({
          content: [{ referenceNumber, ...ACTS[referenceNumber] }],
          totalElements: 1,
          totalPages: 1,
          number: 0,
          size: 50,
          last: true,
        });
      },
    }),
    widgetHtml: async () => "",
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientTransport);
  return client;
}

function text(result: { content?: unknown }): string {
  const [first] = (result.content ?? []) as { text?: string }[];
  return first?.text ?? "";
}

describe("contract_chain", () => {
  it("lists a procurement's acts in date order, amendments marked", async () => {
    const client = await connect();

    const result = await client.callTool({
      name: "contract_chain",
      arguments: { adam: "25symv000000004" },
    });

    const lines = text(result).split("\n");
    expect(lines[0]).toContain("run by ΔΟΚΙΜΑΣΤΙΚΟΣ ΦΟΡΕΑΣ");
    expect(lines.slice(1, 6).map((line) => line.split(" ")[1])).toEqual([
      "2024-03-19",
      "2024-03-21",
      "2025-05-30",
      "2025-06-30",
      "2025-12-18",
    ]);
    expect(text(result)).toContain("Contract amendment 25SYMV000000005");
    expect(text(result)).toContain("with ΔΟΚΙΜΑΣΤΙΚΗ Α.Ε. (ΑΦΜ 800863970)");
    expect(text(result)).toContain("No payment orders are linked");
  });

  it("explains when KIMDIS cannot link an act", async () => {
    const client = await connect();

    const result = await client.callTool({
      name: "contract_chain",
      arguments: { adam: "26SYMV000000009" },
    });

    expect(text(result)).toMatch(/KIMDIS could not link the acts/);
  });
});
