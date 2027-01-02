// A local cache of register responses in SQLite, on by default: repeat
// lookups are fast, the registers (and the user's GEMI quota) see fewer
// requests, and a recent answer survives an outage. It sits under the source
// clients as a `fetch`, so every tool benefits.
//
// Node's built-in node:sqlite means nothing compiles at install. It loads
// only when the cache opens, so `mitroo --help` never touches it.

import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { FetchLike } from "@mitroo/sources/http";
import { NAMES_FILE } from "./company-names";
import { LOOKUP_ASSET } from "./people-lookup";
import { SURNAMES_ASSET } from "./surnames";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

/** Answers worth keeping; 404 means "none found" on GEMI and KIMDIS. */
const CACHEABLE_STATUSES = new Set([200, 404]);
/** Failures after which the last copy beats no answer. */
const UNAVAILABLE_STATUSES = new Set([429, 500, 502, 503, 504]);
/** Bumped when the table changes; an older file is emptied, it is only a cache. */
const SCHEMA_VERSION = 2;

/** How long one kind of answer may be served, in milliseconds after storing. */
export interface Freshness {
  /** Served as it is, without asking the register. */
  fresh: number;
  /**
   * Served at once a while longer, while a background request fetches a new
   * copy for next time; also how long it stands in when the register fails.
   */
  stale: number;
  /**
   * A list of codes, bodies or debtors: its age says nothing of how current
   * a lookup is, so it is left out of "data as of".
   */
  codeList?: true;
}

const CODE_LIST: Freshness = {
  fresh: 30 * DAY,
  stale: 365 * DAY,
  codeList: true,
};

export interface ResponseCacheOptions {
  /** A folder for the cache file, or ":memory:" for tests. */
  dir: string;
  /** Bodies beyond this many bytes are evicted, least recently used first. */
  maxBytes?: number;
  now?: () => number;
}

export interface ResponseCache {
  /** Wraps `fetch` so cacheable register requests are answered from the cache. */
  wrap(fetch: FetchLike): FetchLike;
  /** Deletes rows past their stale limit and enforces the size cap. */
  purge(): void;
  /** Resolves once background refreshes have finished, for tests. */
  idle(): Promise<void>;
  close(): void;
}

interface Row {
  status: number;
  body: string;
  content_type: string | null;
  stored_at: number;
  fresh_until: number;
  stale_until: number;
}

interface Lookup {
  refresh: boolean;
  /** When the oldest answer this lookup used was fetched. */
  oldest: number | null;
}

const lookups = new AsyncLocalStorage<Lookup>();

/**
 * Runs one tool's lookup. With `refresh` it skips cached answers and fetches
 * everything again; either way it reports when the oldest answer it used was
 * fetched, so the reply can say how current its data is.
 */
export async function trackLookup<T>(
  refresh: boolean,
  run: () => Promise<T>,
): Promise<{ result: T; asOf: Date }> {
  const lookup: Lookup = { refresh, oldest: null };
  const result = await lookups.run(lookup, run);
  return { result, asOf: new Date(lookup.oldest ?? Date.now()) };
}

/** Counts an answer fetched at `storedAt` towards the running lookup's age. */
export function noteLookupAge(storedAt: number) {
  const lookup = lookups.getStore();
  if (lookup && (lookup.oldest === null || storedAt < lookup.oldest)) {
    lookup.oldest = storedAt;
  }
}

export function createResponseCache({
  dir,
  maxBytes = 250 * 1024 * 1024,
  now = Date.now,
}: ResponseCacheOptions): ResponseCache {
  const db = openDatabase(dir);
  const version = (
    db.prepare("PRAGMA user_version").get() as {
      user_version: number;
    }
  ).user_version;
  if (version !== SCHEMA_VERSION) {
    db.exec(`
      DROP TABLE IF EXISTS responses;
      DROP TABLE IF EXISTS meta;
      PRAGMA user_version = ${SCHEMA_VERSION};
    `);
  }
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS responses (
      key TEXT PRIMARY KEY,
      status INTEGER NOT NULL,
      body TEXT NOT NULL,
      content_type TEXT,
      size INTEGER NOT NULL,
      stored_at INTEGER NOT NULL,
      fresh_until INTEGER NOT NULL,
      stale_until INTEGER NOT NULL,
      used_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS responses_used_at ON responses (used_at);
    CREATE TABLE IF NOT EXISTS meta (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
  `);
  const read = db.prepare(`
    SELECT status, body, content_type, stored_at, fresh_until, stale_until
    FROM responses WHERE key = ?
  `);
  const touch = db.prepare("UPDATE responses SET used_at = ? WHERE key = ?");
  const write = db.prepare(`
    INSERT INTO responses
      (key, status, body, content_type, size, stored_at, fresh_until, stale_until, used_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (key) DO UPDATE SET
      status = excluded.status, body = excluded.body,
      content_type = excluded.content_type, size = excluded.size,
      stored_at = excluded.stored_at, fresh_until = excluded.fresh_until,
      stale_until = excluded.stale_until, used_at = excluded.used_at
  `);
  const deleteOld = db.prepare("DELETE FROM responses WHERE stale_until < ?");
  // Keep the most recently used rows whose sizes add up to the cap.
  const evict = db.prepare(`
    DELETE FROM responses WHERE key IN (
      SELECT key FROM (
        SELECT key, SUM(size) OVER (ORDER BY used_at DESC, key) AS kept
        FROM responses
      ) WHERE kept > ?
    )
  `);
  const lastPurge = db.prepare(
    "SELECT value FROM meta WHERE name = 'purged_at'",
  );
  const setPurge = db.prepare(
    "INSERT INTO meta (name, value) VALUES ('purged_at', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value",
  );
  const refreshing = new Map<string, Promise<void>>();
  let writes = 0;

  function purge() {
    deleteOld.run(now());
    evict.run(maxBytes);
    setPurge.run(now());
  }

  // Tidy up at startup, at most once a day.
  const purged = (lastPurge.get() as { value: number } | undefined)?.value ?? 0;
  if (now() - purged > DAY) purge();

  async function store(
    key: string,
    response: Response,
    freshness: Freshness,
  ): Promise<string> {
    const text = await response.text();
    const stored = now();
    write.run(
      key,
      response.status,
      text,
      response.headers.get("content-type"),
      Buffer.byteLength(text),
      stored,
      stored + freshness.fresh,
      stored + freshness.stale,
      stored,
    );
    if (++writes % 200 === 0) evict.run(maxBytes);
    return text;
  }

  return {
    wrap(fetch) {
      /** Fetches a new copy after an answer was served stale; one at a time per key. */
      function revalidate(
        key: string,
        url: string,
        init: RequestInit | undefined,
        freshness: Freshness,
      ) {
        if (refreshing.has(key)) return;
        // The caller may be gone by the time this finishes, so its signal stays out.
        const pending = fetch(url, {
          ...init,
          signal: AbortSignal.timeout(30_000),
        })
          .then(async (response) => {
            if (CACHEABLE_STATUSES.has(response.status)) {
              await store(key, response, freshness);
            } else {
              await response.body?.cancel();
            }
          })
          .catch(() => {})
          .finally(() => refreshing.delete(key));
        refreshing.set(key, pending);
      }

      return async (url, init) => {
        const body = typeof init?.body === "string" ? init.body : "";
        const freshness = cachePolicy(url, body, now());
        if (!freshness) return fetch(url, init);
        const noteAge = (storedAt: number) => {
          if (!freshness.codeList) noteLookupAge(storedAt);
        };

        // Keyed by method, URL and body only; headers carry the GEMI key.
        const key = createHash("sha256")
          .update(`${init?.method ?? "GET"} ${url}\n${body}`)
          .digest("hex");
        const cached = read.get(key) as Row | undefined;
        const usable =
          cached && cached.stale_until > now() ? cached : undefined;

        if (usable && !lookups.getStore()?.refresh) {
          touch.run(now(), key);
          noteAge(usable.stored_at);
          if (usable.fresh_until > now()) return respond(usable, "hit");
          revalidate(key, url, init, freshness);
          return respond(usable, "stale");
        }

        let response: Response;
        try {
          response = await fetch(url, init);
        } catch (error) {
          // A cancelled call stays cancelled rather than turning into stale data.
          if (usable && !init?.signal?.aborted) {
            noteAge(usable.stored_at);
            return respond(usable, "stale");
          }
          throw error;
        }
        if (usable && UNAVAILABLE_STATUSES.has(response.status)) {
          await response.body?.cancel();
          noteAge(usable.stored_at);
          return respond(usable, "stale");
        }
        if (!CACHEABLE_STATUSES.has(response.status)) return response;

        const text = await store(key, response, freshness);
        noteAge(now());
        return new Response(text, {
          status: response.status,
          headers: response.headers,
        });
      };
    },
    purge,
    async idle() {
      await Promise.all(refreshing.values());
    },
    close() {
      db.close();
    },
  };
}

/**
 * node:sqlite, loaded on first use. Node 22 calls it experimental in a
 * warning on every start (Node 24.15+ does not); the cache works the same,
 * so that one warning is dropped rather than shown to every user.
 */
export function loadSqlite(): typeof import("node:sqlite") {
  // oxlint-disable-next-line typescript/unbound-method -- called on `process` below.
  const emitWarning = process.emitWarning;
  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    if (String(warning).includes("SQLite is an experimental feature")) return;
    (emitWarning as (...args: unknown[]) => void).call(
      process,
      warning,
      ...rest,
    );
  }) as typeof process.emitWarning;
  try {
    return process.getBuiltinModule("node:sqlite");
  } finally {
    process.emitWarning = emitWarning;
  }
}

/** Opens the cache file readable by its owner only, since GEMI names people. */
function openDatabase(dir: string): DatabaseSync {
  const { DatabaseSync } = loadSqlite();
  if (dir === ":memory:") return new DatabaseSync(":memory:");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, CACHE_FILE);
  const db = new DatabaseSync(file);
  // Before the first write, so SQLite gives the WAL files the same mode.
  chmodSync(file, 0o600);
  return db;
}

function respond(row: Row, state: "hit" | "stale"): Response {
  return new Response(row.body, {
    status: row.status,
    headers: {
      "content-type": row.content_type ?? "application/json",
      "x-mitroo-cache": state,
    },
  });
}

/**
 * How long each kind of register answer may be served, or null to skip the
 * cache. Requests ask for whole calendar quarters (see overview.ts), so a
 * quarter that ended over a month ago is settled: its records still change
 * now and then (revoked decisions, amended contracts), so it is checked daily
 * and may be served for a month. Anything touching recent weeks is checked
 * hourly, since public bodies publish every day, and served for a day at most.
 */
export function cachePolicy(
  url: string,
  body: string,
  now: number,
): Freshness | null {
  const { hostname, pathname, searchParams } = new URL(url);
  const byPeriod = (to: unknown): Freshness =>
    typeof to === "string" && Date.parse(`${to}T23:59:59Z`) < now - 30 * DAY
      ? { fresh: DAY, stale: 30 * DAY }
      : { fresh: HOUR, stale: DAY };

  if (hostname === "diavgeia.gov.gr") {
    // Code lists: decision types, and the 2.5 MB list of public bodies.
    if (
      pathname.endsWith("/types.json") ||
      pathname.endsWith("/organizations.json")
    )
      return CODE_LIST;
    if (!pathname.endsWith("/search/advanced.json")) return null;
    return byPeriod(
      /TO DT\((\d{4}-\d{2}-\d{2})T/.exec(searchParams.get("q") ?? "")?.[1],
    );
  }
  if (hostname === "cerpp.eprocurement.gov.gr") {
    const criteria = parseJson(body);
    // One act, or the acts linked to it: they change rarely, though a chain
    // gains payment orders and amendments over time.
    if (pathname.includes("/adamChain/") || criteria?.referenceNumber) {
      return { fresh: DAY, stale: 7 * DAY };
    }
    // Open tenders are about the days ahead, so always recent.
    if (pathname.endsWith("/notice")) return { fresh: HOUR, stale: DAY };
    if (!pathname.endsWith("/contract")) return null;
    return byPeriod(criteria?.dateTo);
  }
  if (hostname === "opendata-api.businessportal.gr") {
    // Filed documents are PDFs, kept in memory only (documents.ts).
    if (pathname.endsWith("/downloadFile")) return null;
    // Code lists rarely change. Company records can change any day, and name
    // people, so they are gone from disk within a week unless used again.
    return pathname.includes("/metadata/")
      ? CODE_LIST
      : { fresh: DAY, stale: 7 * DAY };
  }
  if (hostname === "www.aade.gr") {
    // The page linking to the current list of debtors is checked hourly, so
    // a maintenance page kept by mistake does not last. The list itself has
    // a new address each time it is published.
    return pathname.startsWith("/dl_assets/")
      ? { fresh: 7 * DAY, stale: 30 * DAY, codeList: true }
      : { fresh: HOUR, stale: 7 * DAY, codeList: true };
  }
  return null;
}

function parseJson(text: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

const CACHE_FILE = "responses.sqlite";

/**
 * The cache folder: `MITROO_CACHE_DIR` if set, else the platform's cache
 * folder. Null when `MITROO_CACHE` is "off".
 */
export function cacheDir(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string | null {
  if (env.MITROO_CACHE === "off") return null;
  if (env.MITROO_CACHE_DIR) return env.MITROO_CACHE_DIR;
  if (platform === "darwin") {
    return join(homedir(), "Library", "Caches", "mitroo");
  }
  if (platform === "win32") {
    const local = env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local");
    return join(local, "mitroo", "Cache");
  }
  return join(env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "mitroo");
}

/** Deletes what mitroo keeps on disk; the folder stays. */
export function clearCache(dir: string): void {
  for (const suffix of ["", "-wal", "-shm"]) {
    rmSync(join(dir, `${CACHE_FILE}${suffix}`), { force: true });
  }
  rmSync(join(dir, LOOKUP_ASSET), { force: true });
  rmSync(join(dir, SURNAMES_ASSET), { force: true });
  rmSync(join(dir, NAMES_FILE), { force: true });
}
