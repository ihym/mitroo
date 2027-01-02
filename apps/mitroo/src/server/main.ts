// The `mitroo` command. It runs from source in the repository (through tsx)
// and as dist/server/mitroo.js in the package; see USAGE below.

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
import packageJson from "../../package.json" with { type: "json" };
import { cacheDir, clearCache, createResponseCache } from "./cache";
import { createCompanyNames } from "./company-names";
import { createDocumentTexts } from "./document-texts";
import { createCopiedGemi } from "./gemi-copy";
import { openDatabaseFile } from "./gemi-db";
import { createOverviewCache } from "./overview";
import { createLookupLoader, createSurnamesLoader } from "./people-lookup-file";
import { createMitrooServer } from "./server";
import { createSources } from "./sources";

const USAGE = `Usage: mitroo [options] [command]

Greek company data from public registers, as an MCP server.

  mitroo --stdio        serve over stdio, for clients that start mitroo
  mitroo                serve Streamable HTTP on http://127.0.0.1:3001/mcp
  mitroo cache path     print where the response cache lives
  mitroo cache clear    delete the response cache
  mitroo --version      print the version

Settings come from the environment: GEMI_API_KEY (from
https://opendata.businessportal.gr/register), MITROO_CACHE=off,
MITROO_CACHE_DIR and PORT. MITROO_GEMI_COPY names a database file to answer
from in place of GEMI; see CONTRIBUTING.md.`;

// From source the file sits in src/server, in the package in dist/server.
const fromSource = import.meta.url.endsWith(".ts");
const widgetFile = fileURLToPath(
  new URL(
    fromSource ? "../../dist/widget.html" : "../widget.html",
    import.meta.url,
  ),
);
// In the repository the GEMI key can live in the root .env file; installed,
// it comes from the client's configuration.
if (fromSource) {
  const envFile = fileURLToPath(new URL("../../../../.env", import.meta.url));
  if (existsSync(envFile)) process.loadEnvFile(envFile);
}

const env = z
  .object({
    GEMI_API_KEY: z.string().min(1).optional(),
    // Points GEMI elsewhere, such as `pnpm fake-gemi` for previews.
    GEMI_BASE_URL: z.url().optional(),
    MITROO_GEMI_COPY: z.string().min(1).optional(),
    PORT: z.coerce.number().int().default(3001),
  })
  .parse(process.env);

const dir = cacheDir();
const args = process.argv.slice(2);

/* oxlint-disable no-console -- these commands print and exit; no MCP client listens. */
if (args.includes("--help") || args.includes("-h")) {
  console.log(USAGE);
} else if (args.includes("--version") || args.includes("-v")) {
  console.log(packageJson.version);
} else if (args[0] === "cache") {
  runCacheCommand(args[1]);
} else {
  start();
}

function runCacheCommand(action: string | undefined) {
  if (action === "path") {
    console.log(dir ?? "The cache is off (MITROO_CACHE=off).");
  } else if (action === "clear") {
    if (dir) clearCache(dir);
    console.log(dir ? `Cleared the cache in ${dir}.` : "The cache is off.");
  } else {
    console.error("Usage: cache path | cache clear");
    process.exitCode = 1;
  }
}

/* oxlint-enable no-console */

function start() {
  const responses = dir ? createResponseCache({ dir }) : null;
  const settings = {
    gemiApiKey: env.GEMI_API_KEY,
    gemiBaseUrl: env.GEMI_BASE_URL,
    cache: responses ?? undefined,
  };
  const db = env.MITROO_GEMI_COPY
    ? openDatabaseFile(env.MITROO_GEMI_COPY)
    : undefined;
  const copy =
    db && createCopiedGemi({ db, live: createSources(settings).liveGemi });
  const sources = createSources({
    ...settings,
    gemiCopy: copy,
    // A copy finds any word itself, and a fake GEMI has companies of its own.
    companyNames:
      dir && !copy && !env.GEMI_BASE_URL
        ? createCompanyNames({ dir })
        : undefined,
    documentTexts: db && createDocumentTexts({ db }),
  });
  const overviews = createOverviewCache();
  const people = {
    lookup: copy ? () => copy.peopleLookup() : createLookupLoader({ dir }),
    surnames: createSurnamesLoader({ dir }),
  };
  const mcpServer = () =>
    createMitrooServer({
      sources,
      cache: overviews,
      people,
      widgetHtml: () =>
        readFile(widgetFile, "utf8").catch(() => {
          throw new Error("The widget is not built; run pnpm build first.");
        }),
      version: packageJson.version,
    });

  // Both entries serve 2025 and 2026-07-28 clients from the same factory:
  // stdio builds one server per connection, HTTP one per request.
  if (process.argv.includes("--stdio")) {
    serveStdio(mcpServer);
    return;
  }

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
