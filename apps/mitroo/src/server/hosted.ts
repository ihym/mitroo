// The hosted mitroo: a Vercel function that serves /mcp to anyone, without a
// key, from the copy of GEMI in Turso. vite.hosted.config.ts builds it. It
// never logs a request or an error's text, since both can name people.

import { AsyncLocalStorage } from "node:async_hooks";
import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AadeDebtorList } from "@mitroo/sources/aade";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { z } from "zod";
import packageJson from "../../package.json" with { type: "json" };
import { createResponseCache } from "./cache";
import { createDailyLimit } from "./daily-limit";
import { createDocumentTexts } from "./document-texts";
import { createCopiedGemi } from "./gemi-copy";
import { createOverviewCache } from "./overview";
import { createSurnamesLoader } from "./people-lookup-file";
import { countInUpstash, createRateLimit, PER_MINUTE } from "./rate-limit";
import { createMitrooServer } from "./server";
import { createSources } from "./sources";
import { openTurso } from "./turso";

/** The only folder a function may write to; it goes with the instance. */
const DIR = "/tmp/mitroo";
/** Generous, since everyone who uses claude.ai shares its few addresses. */
const CALLS_PER_MINUTE = 120;
/**
 * Of GEMI's 8 a minute for everyone, for the filing lists the copy does not
 * hold: half, so one caller leaves some for the rest.
 */
const GEMI_REQUESTS_PER_MINUTE = 4;

const env = z
  .object({
    TURSO_DATABASE_URL: z.string().min(1),
    TURSO_AUTH_TOKEN: z.string().min(1).optional(),
    // For filing lists and their files, which the copy does not hold.
    GEMI_API_KEY: z.string().min(1).optional(),
    // As Vercel's Upstash integration names them.
    KV_REST_API_URL: z.string().min(1).optional(),
    KV_REST_API_TOKEN: z.string().min(1).optional(),
  })
  .parse(process.env);

const settings = {
  gemiApiKey: env.GEMI_API_KEY,
  cache: createResponseCache({ dir: DIR }),
};
const shared =
  env.KV_REST_API_URL && env.KV_REST_API_TOKEN
    ? countInUpstash({ url: env.KV_REST_API_URL, token: env.KV_REST_API_TOKEN })
    : undefined;
const mayCall = createRateLimit({
  name: "calls",
  limit: CALLS_PER_MINUTE,
  period: PER_MINUTE,
  shared,
});
const mayAskGemi = createRateLimit({
  name: "gemi",
  limit: GEMI_REQUESTS_PER_MINUTE,
  period: PER_MINUTE,
  shared,
});
const countLookup = createDailyLimit({ shared });
/** Who the request being answered came from. */
const asking = new AsyncLocalStorage<string>();

const db = openTurso(env.TURSO_DATABASE_URL, env.TURSO_AUTH_TOKEN);
const { liveGemi } = createSources(settings);
const copy = createCopiedGemi({
  db,
  live: liveGemi && {
    async getCompanyDocuments(arGemi) {
      if (!(await mayAskGemi(asking.getStore() ?? ""))) {
        throw new Error("too many companies looked up in the last minute");
      }
      return liveGemi.getCompanyDocuments(arGemi);
    },
  },
});
const sources = createSources({
  ...settings,
  gemiCopy: copy,
  savedDebtors: readDebtors,
  documentTexts: createDocumentTexts({ db }),
});
const overviews = createOverviewCache();
const people = {
  lookup: () => copy.peopleLookup(),
  surnames: createSurnamesLoader({ dir: DIR }),
};
const widget = new URL("widget.html", import.meta.url);

/** The list vite.hosted.config.ts saved, since ΑΑΔΕ refuses Vercel. */
async function readDebtors(): Promise<AadeDebtorList> {
  const file = new URL("debtors.json", import.meta.url);
  const saved = JSON.parse(await readFile(file, "utf8"));
  return { ...saved, debtors: new Map(saved.debtors) };
}

const handle = toNodeHandler(
  createMcpHandler(() =>
    createMitrooServer({
      sources,
      cache: overviews,
      people,
      widgetHtml: () => readFile(widget, "utf8"),
      version: packageJson.version,
      countLookup: (meta) =>
        countLookup({ address: asking.getStore() ?? "", meta }),
    }),
  ),
  {
    onerror: (error) => console.error(`Request failed: ${error.name}`),
  },
);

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
  if (!(await mayCall(caller))) {
    res
      .writeHead(429, { "retry-after": "60", "content-type": "text/plain" })
      .end("Too many requests in the last minute. Try again in a minute.");
    return;
  }
  await asking.run(caller, () => handle(req, res));
}
