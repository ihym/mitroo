// A copy of GEMI's register in SQLite, for a mitroo that answers people who
// have no GEMI key. copy-gemi.ts fills it; createCopiedGemi (gemi-copy.ts)
// reads it in place of GEMI. It is a file here and a Turso database when
// hosted, so everything goes through `Database`. It names people: it is never
// published or committed, and nothing in it is logged.

import { createHash } from "node:crypto";
import { chmodSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import type { GemiCompany } from "@mitroo/sources/gemi";
import { loadSqlite } from "./cache";
import { nameReadings, nameSpelling, readings } from "./text";

export type Value = string | number | Uint8Array | null;
export type Row = Record<string, unknown>;
export interface Statement {
  sql: string;
  args?: Value[];
}

export interface Database {
  read(sql: string, args?: Value[]): Promise<Row[]>;
  /** All of them or none. */
  write(statements: Statement[]): Promise<void>;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS company (
    ar_gemi INTEGER PRIMARY KEY,
    afm INTEGER,
    legal_type INTEGER,
    -- Of the record, so an unchanged one is not written again.
    hash INTEGER NOT NULL,
    record BLOB NOT NULL
  )`,
  "CREATE INDEX IF NOT EXISTS company_afm ON company (afm)",
  // Words only, by GEMI number: the names themselves are in the record.
  ...["company_name", "company_person", "company_filter"].map(
    (table) => `CREATE VIRTUAL TABLE IF NOT EXISTS ${table} USING fts5(
      words, content='', contentless_delete=1, detail=none, tokenize='ascii'
    )`,
  ),
  // When each stretch of the register was last read.
  `CREATE TABLE IF NOT EXISTS stretch (
    first INTEGER PRIMARY KEY, last INTEGER NOT NULL, read_at INTEGER NOT NULL
  )`,
  "CREATE INDEX IF NOT EXISTS stretch_read_at ON stretch (read_at)",
  // Filing lists, kept once someone asked for them.
  `CREATE TABLE IF NOT EXISTS filing (
    ar_gemi INTEGER PRIMARY KEY, record BLOB NOT NULL, read_at INTEGER NOT NULL
  )`,
  // Text of documents someone has read (document-texts.ts). `bytes_so_far` adds
  // up everything saved until then, which tells the oldest to drop.
  `CREATE TABLE IF NOT EXISTS document (
    url TEXT PRIMARY KEY, pages BLOB NOT NULL, read_at INTEGER NOT NULL,
    bytes_so_far INTEGER NOT NULL
  )`,
  "CREATE INDEX IF NOT EXISTS document_bytes ON document (bytes_so_far)",
  "CREATE TABLE IF NOT EXISTS state (name TEXT PRIMARY KEY, value BLOB NOT NULL)",
];

export async function createSchema(db: Database): Promise<void> {
  await db.write(SCHEMA.map((sql) => ({ sql })));
}

/** A database file that only its owner can read, or ":memory:" for tests. */
export function openDatabaseFile(
  file: string,
): Database & { close: () => void } {
  const { DatabaseSync } = loadSqlite();
  if (file !== ":memory:") {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  }
  const db = new DatabaseSync(file);
  if (file !== ":memory:") chmodSync(file, 0o600);
  // The copy job may be writing while mitroo reads.
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 10000;");
  return {
    async read(sql, args = []) {
      return db.prepare(sql).all(...args) as Row[];
    },
    async write(statements) {
      db.exec("BEGIN IMMEDIATE");
      try {
        for (const { sql, args = [] } of statements) {
          db.prepare(sql).run(...args);
        }
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    close: () => db.close(),
  };
}

export async function readState(
  db: Database,
  name: string,
): Promise<Buffer | null> {
  const [row] = await db.read("SELECT value FROM state WHERE name = ?", [name]);
  return row ? bytesOf(row.value) : null;
}

export function stateStatement(name: string, value: Uint8Array): Statement {
  return {
    sql: "INSERT OR REPLACE INTO state (name, value) VALUES (?, ?)",
    args: [name, value],
  };
}

/** Turso sends blobs as ArrayBuffers, node:sqlite as Uint8Arrays. */
export function bytesOf(value: unknown): Buffer {
  return value instanceof ArrayBuffer
    ? Buffer.from(value)
    : Buffer.from(value as Uint8Array);
}

/** The dictionary zlib can use is 32 KB at most. */
const DICTIONARY_BYTES = 32 * 1024;

/**
 * Text the records have in common, field names and descriptions mostly. Each
 * is too short to compress alone; with this they take a sixth of the space.
 */
export function dictionaryOf(sample: GemiCompany[]): Buffer {
  return Buffer.from(sample.map(textOf).join("")).subarray(-DICTIONARY_BYTES);
}

export function pack(value: unknown, dictionary: Uint8Array): Buffer {
  return deflateRawSync(textOf(value), { level: 9, dictionary });
}

export function unpack(packed: unknown, dictionary: Uint8Array): unknown {
  return JSON.parse(
    inflateRawSync(bytesOf(packed), { dictionary }).toString(),
  ) as unknown;
}

/** JSON without the empty fields, which GEMI's schema all lets be missing. */
function textOf(value: unknown): string {
  return JSON.stringify(value, (_key, field: unknown) =>
    field === null || (Array.isArray(field) && !field.length)
      ? undefined
      : field,
  );
}

export function hashOf(company: GemiCompany): number {
  return createHash("sha256").update(textOf(company)).digest().readUIntBE(0, 6);
}

/**
 * A whole name as one word, to tell it from names that only hold its words.
 * The mark keeps it apart from them; the index takes it for a letter.
 */
export function wholeName(reading: string): string {
  return `§${reading.replaceAll(" ", "")}`;
}

/** A name's words as spelled, marked apart from how they sound. */
export function spelledWords(name: string): string[] {
  return nameSpelling(name)
    .split(" ")
    .filter(Boolean)
    .map((word) => `¤${word}`);
}

/** The words a company is found by, and each of its names whole. */
export function nameWords(company: GemiCompany): string {
  const names = [
    company.coNameEl,
    ...(company.coTitlesEl ?? []),
    ...(company.coNamesEn ?? []),
    ...(company.coTitlesEn ?? []),
  ].filter(Boolean);
  // Initials joined and apart: "Δ.Ε.Η." is found as ΔΕΗ, "Κ.Δ. Δοκιμή" as Δ.
  return wordsOf(names, (name) => {
    const joined = nameReadings(name);
    return [
      ...readings(name),
      ...joined,
      ...joined.map(wholeName),
      ...spelledWords(name),
    ];
  });
}

export function personWords(company: GemiCompany): string {
  return wordsOf(
    (company.persons ?? []).flatMap(({ personName }) => personName ?? []),
  );
}

function wordsOf(names: string[], read = readings): string {
  const words = names
    .flatMap(read)
    .flatMap((reading) => reading.split(" "))
    .filter((word) => /[\p{L}\p{N}]/u.test(word));
  return [...new Set(words)].join(" ");
}
