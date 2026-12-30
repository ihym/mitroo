// Copies GEMI's register into the database (gemi-db.ts), a page at a time.
// The first copy takes about a day; after that each night reads a seventh of
// the register again, and writes only what changed. scripts/copy-gemi.ts runs
// it. Every page is saved with how far the copy got, so it can stop anywhere.

import type { GemiCompany } from "@mitroo/sources/gemi";
import { z } from "zod";
import {
  createSchema,
  dictionaryOf,
  hashOf,
  nameWords,
  pack,
  personWords,
  readState,
  stateStatement,
  type Database,
  type Statement,
} from "./gemi-db";
import { filterStatements, indexFilters } from "./gemi-filters";
import {
  registerPages,
  type PagesOptions,
  type RegisterPage,
} from "./register-pages";

/** GEMI's own lists, which a search by filters names things from. */
export const LISTS = [
  "prefectures",
  "municipalities",
  "legalTypes",
  "companyStatuses",
] as const;

/** Read again from where the last run ended, in case companies left since. */
const OVERLAP = 50;
/** The newest companies, read on every run once the copy is complete. */
const NEWEST = 2_000;

const progressSchema = z.object({
  /** Where in the register the next page starts. */
  next: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  /** When a reading first got to the end; null until one has. */
  completeAt: z.number().nullable(),
});
export type CopyProgress = z.infer<typeof progressSchema>;

export async function readProgress(db: Database): Promise<CopyProgress> {
  const state = await readState(db, "progress");
  return state
    ? progressSchema.parse(JSON.parse(state.toString()))
    : { next: 0, total: 0, completeAt: null };
}

export async function copyGemi({
  db,
  pages,
  onPage,
  onIndexed,
  now = Date.now,
  ...options
}: PagesOptions & {
  db: Database;
  /** How many pages to read before stopping. */
  pages: number;
  onPage?: (progress: CopyProgress, changed: number, skipped: number) => void;
  /** While what an older version copied is made searchable by filters. */
  onIndexed?: (upTo: number) => void;
}): Promise<CopyProgress> {
  await createSchema(db);
  const readPage = await registerPages({ ...options, now });
  let progress = await readProgress(db);
  const dictionary =
    (await readState(db, "dictionary")) ?? (await makeDictionary(db, readPage));

  await indexFilters(db, dictionary, onIndexed);
  for (const list of LISTS) {
    const entries = Buffer.from(
      JSON.stringify(await options.gemi.listMetadata(list)),
    );
    await db.write([stateStatement(`list:${list}`, entries)]);
  }

  async function copyPage(offset: number, after: (page: RegisterPage) => void) {
    const page = await readPage(offset);
    after(page);
    const statements = await changes(db, page, dictionary, now());
    await db.write([
      ...statements.map(({ statement }) => statement),
      stateStatement("progress", Buffer.from(JSON.stringify(progress))),
    ]);
    onPage?.(
      progress,
      statements.filter(({ changed }) => changed).length,
      page.count - page.companies.length,
    );
    return page;
  }

  let offset = Math.max(0, progress.next - OVERLAP);
  let done = false;
  for (let read = 0; read < pages && !done; read++) {
    await copyPage(offset, ({ count, total }) => {
      offset += count;
      done = offset >= total;
      progress = {
        next: done ? 0 : offset,
        total,
        completeAt: progress.completeAt ?? (done ? now() : null),
      };
    });
  }
  // A run that got to the end has just read them.
  if (progress.completeAt !== null && !done) {
    for (let at = Math.max(0, progress.total - NEWEST); at < progress.total;) {
      await copyPage(at, ({ count, total }) => {
        at += count;
        progress = { ...progress, total };
      });
    }
  }
  return progress;
}

/** A few records from different parts of the register. */
async function makeDictionary(
  db: Database,
  readPage: (offset: number) => Promise<RegisterPage>,
): Promise<Buffer> {
  const { total, companies } = await readPage(0);
  const sample = companies.slice(-5);
  for (const part of [0.3, 0.6, 0.9]) {
    const page = await readPage(Math.floor(total * part));
    sample.push(...page.companies.slice(0, 5));
  }
  const dictionary = dictionaryOf(sample);
  await db.write([stateStatement("dictionary", dictionary)]);
  return dictionary;
}

/** What a page changes in the database. */
async function changes(
  db: Database,
  { companies, count }: RegisterPage,
  dictionary: Uint8Array,
  readAt: number,
): Promise<{ statement: Statement; changed?: boolean }[]> {
  const first = companies[0]!.arGemi;
  const last = companies.at(-1)!.arGemi;
  const known = new Map(
    (
      await db.read(
        "SELECT ar_gemi, hash FROM company WHERE ar_gemi BETWEEN ? AND ?",
        [first, last],
      )
    ).map((row) => [Number(row.ar_gemi), Number(row.hash)]),
  );
  const statements: { statement: Statement; changed?: boolean }[] = [];
  for (const company of companies) {
    const hash = hashOf(company);
    const before = known.get(company.arGemi);
    known.delete(company.arGemi);
    if (before === hash) continue;
    statements.push(...write(company, hash, before !== undefined, dictionary));
  }
  // The rest have left GEMI, unless some of the page could not be read.
  if (companies.length === count) {
    for (const arGemi of known.keys()) statements.push(...remove(arGemi));
  }
  return [...statements, ...stretch(first, last, readAt)];
}

function write(
  company: GemiCompany,
  hash: number,
  known: boolean,
  dictionary: Uint8Array,
): { statement: Statement; changed?: boolean }[] {
  const { arGemi, afm } = company;
  const people = personWords(company);
  return [
    ...(known ? remove(arGemi).map(({ statement }) => ({ statement })) : []),
    {
      changed: true,
      statement: {
        sql: "INSERT INTO company (ar_gemi, afm, legal_type, hash, record) VALUES (?, ?, ?, ?, ?)",
        args: [
          arGemi,
          afm && /^\d+$/.test(afm) ? Number(afm) : null,
          company.legalType?.id ?? null,
          hash,
          pack(company, dictionary),
        ],
      },
    },
    {
      statement: {
        sql: "INSERT INTO company_name (rowid, words) VALUES (?, ?)",
        args: [arGemi, nameWords(company)],
      },
    },
    ...(people
      ? [
          {
            statement: {
              sql: "INSERT INTO company_person (rowid, words) VALUES (?, ?)",
              args: [arGemi, people],
            },
          },
        ]
      : []),
    ...filterStatements([company]).map((statement) => ({ statement })),
  ];
}

function remove(arGemi: number): { statement: Statement; changed?: boolean }[] {
  return [
    {
      changed: true,
      statement: {
        sql: "DELETE FROM company WHERE ar_gemi = ?",
        args: [arGemi],
      },
    },
    ...["company_name", "company_person", "company_filter"].map((table) => ({
      statement: {
        sql: `DELETE FROM ${table} WHERE rowid = ?`,
        args: [arGemi],
      },
    })),
  ];
}

/** Notes when these companies were read, over what was noted before. */
function stretch(
  first: number,
  last: number,
  readAt: number,
): { statement: Statement }[] {
  return [
    {
      // One reaching further keeps its end.
      sql: `INSERT OR REPLACE INTO stretch (first, last, read_at)
        SELECT ? + 1, last, read_at FROM stretch
        WHERE first <= ? AND last > ? ORDER BY first DESC LIMIT 1`,
      args: [last, last, last],
    },
    {
      sql: "DELETE FROM stretch WHERE first BETWEEN ? AND ?",
      args: [first, last],
    },
    {
      sql: "INSERT INTO stretch (first, last, read_at) VALUES (?, ?, ?)",
      args: [first, last, readAt],
    },
  ].map((statement) => ({ statement }));
}
