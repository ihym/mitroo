// Rules every tool follows, checked on what the server lists, so a new tool
// is covered without anyone adding it here.

import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { expect, it } from "vite-plus/test";
import { WIDGET_URI } from "../shared/widget";
import { createMitrooServer } from "./server";
import { createSources } from "./sources";

async function listTools() {
  const server = createMitrooServer({
    sources: createSources({}),
    widgetHtml: async () => "",
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientTransport);
  const { tools } = await client.listTools();
  await client.close();
  return tools;
}

const tools = await listTools();

it.each(tools.map((tool) => [tool.name, tool] as const))(
  "%s is read-only, described, and shows the one widget or none",
  (_name, tool) => {
    expect(tool.title).toBeTruthy();
    expect(tool.description).toBeTruthy();
    expect(tool.annotations).toMatchObject({
      readOnlyHint: true,
      openWorldHint: true,
    });
    // Dropped in silence, a misnamed filter answers another question.
    expect(tool.inputSchema.additionalProperties).toBe(false);
    const properties = Object.entries(tool.inputSchema.properties ?? {});
    for (const [name, schema] of properties) {
      expect(schema, `${name} needs a description`).toHaveProperty(
        "description",
      );
    }
    const ui = tool._meta?.ui as { resourceUri?: string } | undefined;
    if (ui) expect(ui.resourceUri).toBe(WIDGET_URI);
  },
);
