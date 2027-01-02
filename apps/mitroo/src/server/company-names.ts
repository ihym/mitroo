// The names of GEMI's companies, in a file the nightly job publishes beside
// the people lookup. GEMI's own search compares whole names, so a word alone
// misses companies with longer ones (`comparesWholeNames` in sources.ts). The
// file is a SQLite database, so a search reads only what it needs and nothing
// stays in memory. Sole traders are left out: their names are people's.

import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import { pipeline } from "node:stream/promises";
import { createBrotliDecompress } from "node:zlib";
import { GEMI_SOLE_TRADER, type GemiCompany } from "@mitroo/sources/gemi";
import { SourceHttpError, type FetchLike } from "@mitroo/sources/http";
import { loadSqlite } from "./cache";
import { BRANCHES } from "./people-lookup";
import { RELEASE_URL, type LoaderOptions } from "./people-lookup-file";
import { nameReadings, readings } from "./text";

/** The layout's number, also in the names so each mitroo finds its own. */
const LAYOUT = 1;
export const NAMES_FILE = `company-names-${LAYOUT}.sqlite`;
/** The published file. */
export const NAMES_ASSET = `${NAMES_FILE}.br`;

/**
 * How tax IDs of legal entities begin. GEMI has a person's own on some 400
 * companies (2 January 2027), which stay out of a file anyone can download.
 */
const ENTITY_AFM = /^(0[89]|[789])\d+$/;

/** At 30 MB, asked for less often than the people lookup's 8. */
const FRESH_MS = 7 * 24 * 60 * 60_000;
const RETRY_MS = 5 * 60_000;
/**
 * A search waits this long for the first download, which then goes on. It took
 * 6 to 14 seconds (2 January 2027), and a client waits about a minute.
 */
const FIRST_WAIT_MS = 20_000;
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000;
/** Five times its size on 2 January 2027. */
const MAX_BYTES = 400 * 1024 * 1024;
/** What a download that was cut off left behind is removed after this. */
const LEFTOVER_MS = 60 * 60_000;
/**
 * Read for search.ts to rank, the shortest names first: with a common word,
 * those are the likeliest to be the one typed.
 */
const MAX_WITH_WORDS = 2_000;
const MAX_WITH_BEGINNINGS = 1_000;

export interface CompanyNames {
  /** The first search starts the download; null when there is no file. */
  search(name: string): Promise<GemiCompany[] | "downloading" | null>;
}

/** Companies just read, in place of all known from `first` to `last`. */
export interface NamesPart {
  companies: GemiCompany[];
  first: number;
  last: number;
}

/** Puts what was read into the file, which it creates when there is none. */
export function updateNames(file: string, parts: NamesPart[]): number {
  const { DatabaseSync } = loadSqlite();
  const db = new DatabaseSync(file);
  try {
    db.exec(`PRAGMA user_version = ${LAYOUT};
      CREATE TABLE IF NOT EXISTS label (
        id INTEGER PRIMARY KEY, text TEXT NOT NULL UNIQUE
      );
      -- Names: the Greek one, the trading ones and the Latin ones, as JSON.
      CREATE TABLE IF NOT EXISTS company (
        ar_gemi INTEGER PRIMARY KEY, afm INTEGER NOT NULL, legal_type INTEGER,
        status INTEGER, place INTEGER, names TEXT NOT NULL
      );
      BEGIN;`);
    const remove = db.prepare(
      "DELETE FROM company WHERE ar_gemi BETWEEN ? AND ?",
    );
    const addLabel = db.prepare(
      "INSERT OR IGNORE INTO label (text) VALUES (?)",
    );
    const add = db.prepare(`INSERT OR REPLACE INTO company
      VALUES (?, ?, ?, (SELECT id FROM label WHERE text = ?),
        (SELECT id FROM label WHERE text = ?), ?)`);
    for (const { companies, first, last } of parts) {
      remove.run(first, last);
      for (const company of companies) {
        const { arGemi, afm, legalType } = company;
        if (
          company.isBranch ||
          arGemi % BRANCHES ||
          !ENTITY_AFM.test(afm ?? "")
        )
          continue;
        if (legalType?.id === GEMI_SOLE_TRADER) continue;
        const status = company.status?.descr ?? null;
        const place = company.municipality?.descr ?? null;
        for (const text of [status, place]) if (text) addLabel.run(text);
        const names = JSON.stringify(namesOf(company));
        add.run(
          arGemi,
          Number(afm),
          legalType?.id ?? null,
          status,
          place,
          names,
        );
      }
    }
    // Made again each time, in a minute or two: an index that can drop a
    // company is larger to download.
    db.exec(`DROP TABLE IF EXISTS word;
      CREATE VIRTUAL TABLE word USING fts5(
        words, content='', columnsize=0, detail=none, tokenize='ascii'
      );`);
    const index = db.prepare("INSERT INTO word (rowid, words) VALUES (?, ?)");
    let count = 0;
    for (const row of db
      .prepare("SELECT ar_gemi, names FROM company")
      .iterate()) {
      const names = JSON.parse(String(row.names)) as Names;
      index.run(Number(row.ar_gemi), [...wordsOf(names.flat())].join(" "));
      count++;
    }
    db.exec("INSERT INTO word (word) VALUES ('optimize'); COMMIT; VACUUM;");
    return count;
  } finally {
    db.close();
  }
}

type Names = [greek: string, trading: string[], latin: string[]];

function namesOf(company: GemiCompany): Names {
  const greek = company.coNameEl;
  const trading = (company.coTitlesEl ?? []).filter(
    (title) => title && title !== greek,
  );
  const words = wordsOf([greek, ...trading]);
  // Most only spell the Greek ones in Latin letters, which `readings` does.
  const latin = [
    ...(company.coNamesEn ?? []),
    ...(company.coTitlesEn ?? []),
  ].filter(
    (name) =>
      name &&
      !nameReadings(name).some((reading) =>
        reading.split(" ").every((word) => words.has(word)),
      ),
  );
  return [greek, trading, [...new Set(latin)]];
}

function wordsOf(names: string[]): Set<string> {
  // Initials joined and apart, as in gemi-db.ts.
  return new Set(
    names
      .flatMap((name) => [...readings(name), ...nameReadings(name)])
      .flatMap((reading) => reading.split(" "))
      .filter(Boolean),
  );
}

function searchFile(db: DatabaseSync, name: string): GemiCompany[] {
  const asked = nameReadings(name).filter(Boolean);
  if (!asked.length) return [];
  const all = (after: string) =>
    asked.map(
      (reading) =>
        `(${reading
          .split(" ")
          .map((word) => `"${word}"${after}`)
          .join(" AND ")})`,
    );
  const find =
    db.prepare(`SELECT c.*, s.text AS status_text, p.text AS place_text
    FROM word JOIN company c ON c.ar_gemi = word.rowid
    LEFT JOIN label s ON s.id = c.status LEFT JOIN label p ON p.id = c.place
    WHERE word MATCH ? ORDER BY length(c.names) LIMIT ?`);
  const rows = [
    ...find.all(all("").join(" OR "), MAX_WITH_WORDS),
    ...find.all(
      [
        ...all("*"),
        // "open council" is OPENCOUNCIL. Read without the space, since letters
        // across it may sound as one.
        ...nameReadings(name.replace(/\s+/g, "")).map(
          (reading) => `"${reading.replaceAll(" ", "")}"*`,
        ),
      ].join(" OR "),
      MAX_WITH_BEGINNINGS,
    ),
  ];
  return [
    ...new Map(rows.map((row) => [Number(row.ar_gemi), row])).values(),
  ].map((row) => {
    const [greek, trading, latin] = JSON.parse(String(row.names)) as Names;
    const described = (id: unknown, text: unknown) =>
      text === null ? null : { id: Number(id), descr: String(text) };
    return {
      arGemi: Number(row.ar_gemi),
      afm: String(row.afm).padStart(9, "0"),
      coNameEl: greek,
      coTitlesEl: trading,
      coNamesEn: latin,
      isBranch: false,
      legalType:
        row.legal_type === null
          ? null
          : { id: Number(row.legal_type), descr: "" },
      status: described(row.status, row.status_text),
      municipality: described(row.place, row.place_text),
    };
  });
}

/** Downloads the file when first needed, and a newer one once a week. */
export function createCompanyNames({
  dir,
  fetch = (url, init) => globalThis.fetch(url, init),
  now = Date.now,
}: LoaderOptions & { dir: string }): CompanyNames {
  const file = join(dir, NAMES_FILE);
  let held: { db: DatabaseSync; since: number } | null = null;
  let failedAt = Number.NEGATIVE_INFINITY;
  let download: Promise<void> | null = null;

  /** Opens the file on disk, unless the one held is as new. */
  async function open() {
    try {
      const { mtimeMs } = await stat(file);
      if (held && held.since >= mtimeMs) return;
      const db = openNames(file);
      held?.db.close();
      held = { db, since: mtimeMs };
    } catch {
      // Missing or damaged: what is held serves until the next download.
    }
  }

  return {
    async search(name) {
      if (!held || now() - held.since >= FRESH_MS) {
        // Another mitroo may have downloaded it.
        await open();
        if (
          (!held || now() - held.since >= FRESH_MS) &&
          now() - failedAt >= RETRY_MS
        ) {
          download ??= fetchNames(dir, file, fetch, now)
            .then(open)
            .catch(() => {
              failedAt = now();
            })
            .finally(() => {
              download = null;
            });
        }
      }
      if (!held && download) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const waited = new Promise<void>((resolve) => {
          timer = setTimeout(resolve, FIRST_WAIT_MS);
        });
        await Promise.race([download, waited]);
        clearTimeout(timer);
      }
      if (held) return searchFile(held.db, name);
      return download && "downloading";
    },
  };
}

function openNames(file: string): DatabaseSync {
  const { DatabaseSync } = loadSqlite();
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    // Reads the index too, so a damaged file fails here.
    db.prepare("SELECT rowid FROM word WHERE word MATCH 'a' LIMIT 1").get();
    db.prepare("SELECT ar_gemi FROM company LIMIT 1").get();
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/** Under another name first, so no mitroo opens half a file. */
async function fetchNames(
  dir: string,
  file: string,
  fetch: FetchLike,
  now: () => number,
) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  for (const name of await readdir(dir)) {
    if (!name.startsWith(`${NAMES_FILE}.`)) continue;
    const left = join(dir, name);
    const age = await stat(left).then(
      ({ mtimeMs }) => now() - mtimeMs,
      () => 0,
    );
    if (age > LEFTOVER_MS) await rm(left, { force: true });
  }
  const url = `${RELEASE_URL}/${NAMES_ASSET}`;
  const response = await fetch(url, {
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new SourceHttpError("GitHub", response.status, url, "");
  }
  const part = `${file}.${randomUUID()}`;
  try {
    await pipeline(
      Readable.fromWeb(response.body as ReadableStream<Uint8Array>),
      createBrotliDecompress(),
      async function* (chunks: AsyncIterable<Buffer>) {
        let bytes = 0;
        for await (const chunk of chunks) {
          bytes += chunk.length;
          if (bytes > MAX_BYTES) throw new Error("The names are too large.");
          yield chunk;
        }
      },
      createWriteStream(part, { mode: 0o600 }),
    );
    openNames(part).close();
    await rename(part, file);
  } catch (error) {
    await rm(part, { force: true });
    throw error;
  }
}
