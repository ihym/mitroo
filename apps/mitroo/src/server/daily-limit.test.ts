import { Client } from "@modelcontextprotocol/client";
import {
  InMemoryTransport,
  type CallToolResult,
} from "@modelcontextprotocol/server";
import { describe, expect, it } from "vite-plus/test";
import { createDailyLimit } from "./daily-limit";
import { createMitrooServer } from "./server";
import { createSources } from "./sources";

const COMPANY = { name: "find_company", arguments: { name: "δοκιμη" } };
const BRANCHES = { name: "company_branches", arguments: { arGemi: [1] } };

/** One day's lookups on the hosted mitroo, and whether each was refused. */
function day(limits: { perPerson: number; forEveryone: number }) {
  const countLookup = createDailyLimit({ ...limits, now: () => 0 });
  return async (
    address: string,
    {
      tool = COMPANY,
      subject,
    }: { tool?: typeof COMPANY | typeof BRANCHES; subject?: string } = {},
  ) => {
    const server = createMitrooServer({
      sources: createSources({ fetch: async () => Response.json({}) }),
      widgetHtml: async () => "",
      countLookup: (meta) => countLookup({ address, meta }),
    });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(clientSide);
    const result = (await client.callTool({
      ...tool,
      _meta: subject ? { "openai/subject": subject } : undefined,
    })) as CallToolResult;
    await client.close();
    const [block] = result.content;
    const text = block?.type === "text" ? block.text : "";
    return { text, refused: text.includes("start again at midnight") };
  };
}

describe("the daily limit", () => {
  it("tells a person when their lookups are used up, and what to do", async () => {
    const lookup = day({ perPerson: 1, forEveryone: 100 });
    expect((await lookup("192.0.2.1")).refused).toBe(false);
    const { text } = await lookup("192.0.2.1");
    expect(text).toContain("used today's 1 free mitroo lookups");
    expect(text).toContain("https://potm.dev/mitroo");
    expect((await lookup("192.0.2.2")).refused).toBe(false);
  });

  it("tells people on ChatGPT apart, though they share an address", async () => {
    const lookup = day({ perPerson: 1, forEveryone: 100 });
    await lookup("192.0.2.1", { subject: "one" });
    expect((await lookup("192.0.2.1", { subject: "one" })).refused).toBe(true);
    expect((await lookup("192.0.2.1", { subject: "two" })).refused).toBe(false);
  });

  it("holds people on Claude only to everyone's lookups", async () => {
    const lookup = day({ perPerson: 1, forEveryone: 3 });
    for (const address of ["160.79.104.10", "160.79.104.10", "153.61.216.9"]) {
      expect((await lookup(address)).refused).toBe(false);
    }
    const { text } = await lookup("160.79.104.10");
    expect(text).toContain("3 for everyone together");
    expect((await lookup("192.0.2.1")).refused).toBe(true);
  });

  it("does not count the branches the widget loads by itself", async () => {
    const lookup = day({ perPerson: 1, forEveryone: 100 });
    await lookup("192.0.2.1", { tool: BRANCHES });
    expect((await lookup("192.0.2.1")).refused).toBe(false);
    const { text } = await lookup("192.0.2.1", { tool: BRANCHES });
    expect(text).toBe("GEMI is not connected.");
  });
});
