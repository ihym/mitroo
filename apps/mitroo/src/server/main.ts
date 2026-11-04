// Starts mitroo over stdio (for desktop clients that launch it themselves) or
// over Streamable HTTP on localhost (for test hosts and tunnels).
//
//   tsx src/server/main.ts           HTTP on http://127.0.0.1:3001/mcp
//   tsx src/server/main.ts --stdio   stdio

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import {
  localhostHostValidation,
  localhostOriginValidation,
  toNodeHandler,
} from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import { createOverviewCache } from "./overview";
import { createMitrooServer } from "./server";
import { createSources } from "./sources";

// A self-run setup keeps its GEMI key in the repository's .env file.
const envFile = fileURLToPath(new URL("../../../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const env = z
  .object({
    GEMI_API_KEY: z.string().min(1).optional(),
    PORT: z.coerce.number().int().default(3001),
  })
  .parse(process.env);

const widgetFile = fileURLToPath(
  new URL("../../dist/widget.html", import.meta.url),
);
const sources = createSources({ gemiApiKey: env.GEMI_API_KEY });
const cache = createOverviewCache();
const mcpServer = () =>
  createMitrooServer({
    sources,
    cache,
    widgetHtml: () =>
      readFile(widgetFile, "utf8").catch(() => {
        throw new Error("The widget is not built; run pnpm build first.");
      }),
  });

// Both entries serve 2025 and 2026-07-28 clients from the same factory: stdio
// builds one server per connection, HTTP one per request.
if (process.argv.includes("--stdio")) {
  serveStdio(mcpServer);
} else {
  const validateHost = localhostHostValidation();
  const validateOrigin = localhostOriginValidation();
  const handle = toNodeHandler(createMcpHandler(mcpServer), {
    onerror: (error) => console.error(error),
  });

  createServer(async (req, res) => {
    if (!validateHost(req, res) || !validateOrigin(req, res)) return;
    if (new URL(req.url ?? "/", "http://localhost").pathname !== "/mcp") {
      res.writeHead(404).end();
      return;
    }
    // Browser-based test hosts call from another localhost port.
    if (req.headers.origin) {
      res.setHeader("access-control-allow-origin", req.headers.origin);
      res.setHeader("access-control-allow-methods", "GET, POST, DELETE");
      res.setHeader("access-control-allow-headers", "*");
      res.setHeader("access-control-expose-headers", "*");
    }
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }
    await handle(req, res);
  }).listen(env.PORT, "127.0.0.1", () => {
    console.error(`mitroo MCP server on http://127.0.0.1:${env.PORT}/mcp`);
  });
}
