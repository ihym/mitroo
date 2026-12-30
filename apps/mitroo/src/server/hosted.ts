// The hosted mitroo: a Vercel function that serves /mcp to anyone, without a
// key, from the copy of GEMI in Turso. vite.hosted.config.ts builds it. It
// never logs a request or an error's text, since both can name people.

import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { z } from "zod";
import packageJson from "../../package.json" with { type: "json" };
import { createResponseCache } from "./cache";
import { createDocumentTexts } from "./document-texts";
import { createCopiedGemi } from "./gemi-copy";
import { createOverviewCache } from "./overview";
import { createSurnamesLoader } from "./people-lookup-file";
import { createRateLimit } from "./rate-limit";
import { createMitrooServer } from "./server";
import { createSources } from "./sources";
import { openTurso } from "./turso";

/** The only folder a function may write to; it goes with the instance. */
const DIR = "/tmp/mitroo";
/** Generous, since everyone who uses claude.ai shares its few addresses. */
const CALLS_PER_MINUTE = 120;

const env = z
  .object({
    TURSO_DATABASE_URL: z.string().min(1),
    TURSO_AUTH_TOKEN: z.string().min(1).optional(),
    // For filing lists and their files, which the copy does not hold.
    GEMI_API_KEY: z.string().min(1).optional(),
  })
  .parse(process.env);

const settings = {
  gemiApiKey: env.GEMI_API_KEY,
  cache: createResponseCache({ dir: DIR }),
};
const db = openTurso(env.TURSO_DATABASE_URL, env.TURSO_AUTH_TOKEN);
const copy = createCopiedGemi({
  db,
  live: createSources(settings).liveGemi,
});
const sources = createSources({
  ...settings,
  gemiCopy: copy,
  documentTexts: createDocumentTexts({ db }),
});
const overviews = createOverviewCache();
const people = {
  lookup: () => copy.peopleLookup(),
  surnames: createSurnamesLoader({ dir: DIR }),
};
const widget = new URL("widget.html", import.meta.url);

const handle = toNodeHandler(
  createMcpHandler(() =>
    createMitrooServer({
      sources,
      cache: overviews,
      people,
      widgetHtml: () => readFile(widget, "utf8"),
      version: packageJson.version,
    }),
  ),
  {
    onerror: (error) => console.error(`Request failed: ${error.name}`),
  },
);
const mayCall = createRateLimit(CALLS_PER_MINUTE);

export default async function mcp(req: IncomingMessage, res: ServerResponse) {
  // Nothing here depends on who asks, so any page may call it.
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-methods", "GET, POST, DELETE");
  res.setHeader("access-control-allow-headers", "*");
  res.setHeader("access-control-expose-headers", "*");
  if (req.method === "OPTIONS") {
    res.writeHead(204).end();
    return;
  }
  // Vercel sets it, over anything the caller sent.
  const caller = String(req.headers["x-real-ip"] ?? "");
  if (!mayCall(caller)) {
    res.writeHead(429, { "retry-after": "60" }).end();
    return;
  }
  await handle(req, res);
}
