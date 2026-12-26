// Starts the real entry point over stdio, as a desktop client would, and
// checks both protocol eras connect. Only calls that need no network.

import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vite-plus/test";
import { createMitrooServer } from "./server";
import { createSources } from "./sources";

const tsx = fileURLToPath(
  new URL("../../node_modules/tsx/dist/cli.mjs", import.meta.url),
);
const main = fileURLToPath(new URL("./main.ts", import.meta.url));

/** The tool and prompt names the server defines, listed in process. */
async function inProcess() {
  const server = createMitrooServer({
    sources: createSources({}),
    widgetHtml: async () => "",
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "in process", version: "0.0.0" });
  await client.connect(clientTransport);
  const { tools } = await client.listTools();
  const { prompts } = await client.listPrompts();
  await client.close();
  return {
    tools: tools.map((tool) => tool.name).sort(),
    prompts: prompts.map((prompt) => prompt.name).sort(),
  };
}

describe.each([
  ["2025", { mode: "legacy" }],
  ["2026-07-28", { mode: { pin: "2026-07-28" } }],
] as const)(
  "the stdio server on the %s protocol",
  (_era, versionNegotiation) => {
    it("lists its tools and prompt and validates input", async () => {
      const client = new Client(
        { name: "stdio test", version: "0.0.0" },
        { versionNegotiation },
      );
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [tsx, main, "--stdio"],
          // Keeps the test out of the person's real cache folder.
          env: { PATH: process.env.PATH ?? "", MITROO_CACHE: "off" },
          stderr: "ignore",
        }),
      );
      try {
        // The real entry point offers what the server defines, no more or less.
        const { tools } = await client.listTools();
        const { prompts } = await client.listPrompts();
        const expected = await inProcess();
        expect(tools.map((tool) => tool.name).sort()).toEqual(expected.tools);
        expect(prompts.map((prompt) => prompt.name).sort()).toEqual(
          expected.prompts,
        );

        const result = await client.callTool({
          name: "company_overview",
          arguments: { afm: "123" },
        });
        expect(result.isError).toBe(true);
      } finally {
        await client.close();
      }
    }, 20_000);
  },
);
