// Finds companies in the copy of GEMI by place, activity, legal form, status
// and founding date. Each company's are words in one full-text index, as its
// name is (gemi-db.ts): columns with their own indexes would take ten times
// the space, and as many of the rows a free Turso database may write.

import type {
  GemiCompany,
  GemiMetadataEntry,
  GemiMetadataList,
} from "@mitroo/sources/gemi";
import {
  readState,
  stateStatement,
  unpack,
  type Database,
  type Statement,
} from "./gemi-db";

/** What to look for; within each list any one will do. */
export interface CompanyFilters {
  municipalities: number[];
  /** The start of the main activity's code (ΚΑΔ): 41, or 41200000. */
  activities: string[];
  legalTypes: number[];
  /** Null for any status. */
  active: boolean | null;
  /** Founding dates, YYYY-MM-DD, both days included. */
  founded: { from: string; to: string } | null;
}

export interface CompanyPage {
  companies: GemiCompany[];
  total: number;
  /** False when there are more than `total`. */
  exact: boolean;
}

/** Counting reads a row for each, out of 500 million a month on Turso. */
const MAX_COUNTED = 100_000;
const BATCH = 1_000;
const STATE = "filters";
const DONE = "done";

/**
 * The current one, or else the last: one active company in eight has an end
 * date on its only main activity (30 December 2026).
 */
export function mainActivity(company: GemiCompany) {
  const mains = (company.activities ?? []).filter(
    ({ type }) => type === "Κύρια",
  );
  return (
    mains.find(({ dtTo }) => !dtTo) ??
    mains.sort((a, b) => (b.dtTo ?? "").localeCompare(a.dtTo ?? ""))[0]
  )?.activity;
}

function filterWords(company: GemiCompany): string {
  const activity = mainActivity(company)?.id;
  return [
    company.municipality?.id != null && `o${company.municipality.id}`,
    company.legalType?.id != null && `l${company.legalType.id}`,
    company.status?.id != null && `s${company.status.id}`,
    activity && `m${activity}`,
    company.incorporationDate &&
      `f${company.incorporationDate.slice(0, 10).replaceAll("-", "")}`,
  ]
    .filter(Boolean)
    .join(" ");
}

/** Adds companies to the index, over what it had of them. Not branches. */
export function filterStatements(companies: GemiCompany[]): Statement[] {
  const rows = companies.filter(({ arGemi }) => arGemi % 1000 === 0);
  if (!rows.length) return [];
  return [
    {
      sql: `INSERT OR REPLACE INTO company_filter (rowid, words) VALUES ${rows
        .map(() => "(?, ?)")
        .join(", ")}`,
      args: rows.flatMap((company) => [company.arGemi, filterWords(company)]),
    },
  ];
}

/**
 * Indexes what was copied before there was an index, in batches, going on
 * from where it last stopped.
 */
export async function indexFilters(
  db: Database,
  dictionary: Uint8Array,
  onBatch?: (upTo: number) => void,
): Promise<void> {
  const state = (await readState(db, STATE))?.toString();
  if (state === DONE) return;
  let last = Number(state ?? 0);
  for (;;) {
    const rows = await db.read(
      `SELECT ar_gemi, record FROM company
        WHERE ar_gemi > ? AND ar_gemi % 1000 = 0 ORDER BY ar_gemi LIMIT ${BATCH}`,
      [last],
    );
    const done = rows.length < BATCH;
    if (rows.length) last = Number(rows.at(-1)!.ar_gemi);
    await db.write([
      ...filterStatements(
        rows.map((row) => unpack(row.record, dictionary) as GemiCompany),
      ),
      stateStatement(STATE, Buffer.from(done ? DONE : String(last))),
    ]);
    onBatch?.(last);
    if (done) return;
  }
}

/** One of GEMI's own lists, saved by the copy job; null before it has run. */
export async function readList(
  db: Database,
  list: GemiMetadataList,
): Promise<GemiMetadataEntry[] | null> {
  const entries = await readState(db, `list:${list}`);
  return entries && (JSON.parse(entries.toString()) as GemiMetadataEntry[]);
}

export async function filtersReady(db: Database): Promise<boolean> {
  return (await readState(db, STATE))?.toString() === DONE;
}

/** GEMI numbers matching the filters, the latest first. */
export async function filteredNumbers(
  db: Database,
  filters: CompanyFilters,
  { offset, size }: { offset: number; size: number },
): Promise<{ numbers: number[]; total: number; exact: boolean }> {
  const statuses =
    filters.active === null
      ? []
      : ((await readList(db, "companyStatuses")) ?? [])
          .filter(({ isActive }) => Boolean(isActive) === filters.active)
          .map(({ id }) => id);
  const any = (words: string[]) =>
    words.length ? [`(${words.join(" OR ")})`] : [];
  const match = [
    ...any(filters.municipalities.map((id) => `o${id}`)),
    ...any(filters.activities.map((code) => `m${code}*`)),
    ...any(filters.legalTypes.map((id) => `l${id}`)),
    ...any(statuses.map((id) => `s${id}`)),
    ...any(
      filters.founded
        ? datePrefixes(filters.founded.from, filters.founded.to).map(
            (prefix) => `f${prefix}*`,
          )
        : [],
    ),
  ].join(" AND ");
  const [rows, [counted]] = await Promise.all([
    db.read(
      `SELECT rowid AS ar_gemi FROM company_filter WHERE company_filter MATCH ?
        ORDER BY rowid DESC LIMIT ? OFFSET ?`,
      [match, size, offset],
    ),
    db.read(
      `SELECT count(*) AS total FROM (SELECT 1 FROM company_filter
        WHERE company_filter MATCH ? LIMIT ${MAX_COUNTED + 1})`,
      [match],
    ),
  ]);
  const total = Number(counted!.total);
  return {
    numbers: rows.map((row) => Number(row.ar_gemi)),
    total: Math.min(total, MAX_COUNTED),
    exact: total <= MAX_COUNTED,
  };
}

/**
 * A range of days as the starts of their YYYYMMDD: whole years (2025), then
 * whole months (202601), then days.
 */
export function datePrefixes(from: string, to: string): string[] {
  const day = (time: number) => new Date(time).toISOString().slice(0, 10);
  const end = Date.parse(to);
  const prefixes: string[] = [];
  for (let at = Date.parse(from); at <= end;) {
    const [year, month, date] = day(at).split("-") as [string, string, string];
    const spans: [string, number][] = [
      [`${year}`, Date.UTC(Number(year) + 1, 0, 1)],
      [`${year}${month}`, Date.UTC(Number(year), Number(month), 1)],
      [`${year}${month}${date}`, at + 86_400_000],
    ];
    const [prefix, next] = spans.find(
      ([, after], index) =>
        after - 86_400_000 <= end &&
        (index === 2 || (date === "01" && (index === 1 || month === "01"))),
    )!;
    prefixes.push(prefix);
    at = next;
  }
  return prefixes;
}
