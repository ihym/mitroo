// Answers from the copy of GEMI (gemi-db.ts) in place of GEMI itself, so the
// tools work the same without a key. Filing lists are not in the copy: those
// come from GEMI when someone asks, and are kept.

import {
  gemiCompanySchema,
  type GemiClient,
  type GemiCompany,
  type GemiCompanySearch,
  type GemiDocumentSet,
} from "@mitroo/sources/gemi";
import { noteLookupAge } from "./cache";
import { readProgress } from "./copy-gemi";
import {
  pack,
  readState,
  spelledWords,
  unpack,
  wholeName,
  type Database,
  type Row,
} from "./gemi-db";
import { filteredNumbers, filtersReady, readList } from "./gemi-filters";
import type { CandidateLookup } from "./people-lookup-file";
import type { Gemi } from "./sources";
import { nameReadings, readings } from "./text";

/** As many as a page of GEMI's own search. */
const MAX_RESULTS = 200;
/** Enough companies to check for one name; person.ts stops at 50 entries. */
const MAX_CANDIDATES = 1_000;
const FILINGS_FRESH_MS = 7 * 24 * 60 * 60_000;
/** Everyone shares one key's quota, so the rest of an answer cannot wait. */
const FILINGS_WAIT_MS = 10_000;

const NOT_INDEXED =
  "This copy of GEMI cannot be searched by filters until its next nightly update";

export interface CopiedGemi extends Gemi {
  /** Finds people in the copy, in place of the published lookup file. */
  peopleLookup(): Promise<CandidateLookup>;
}

/** A record, and when its stretch of the register was last read. */
const RECORD = `c.ar_gemi, c.record,
  (SELECT read_at FROM stretch WHERE first <= c.ar_gemi
    ORDER BY first DESC LIMIT 1) AS read_at`;

export function createCopiedGemi({
  db,
  live = null,
  now = Date.now,
}: {
  db: Database;
  /** GEMI itself, for filing lists. */
  live?: Pick<GemiClient, "getCompanyDocuments"> | null;
  now?: () => number;
}): CopiedGemi {
  let dictionary: Promise<Buffer> | undefined;
  function loadDictionary() {
    dictionary ??= readState(db, "dictionary")
      .then((bytes) => {
        if (!bytes) throw new Error("The copy of GEMI is empty");
        return bytes;
      })
      .catch((error: unknown) => {
        // Retry on the next call instead of keeping the failure.
        dictionary = undefined;
        throw error;
      });
    return dictionary;
  }

  /** Until the first copy ends, what is missing may just not be read yet. */
  async function complete(): Promise<number> {
    const { completeAt, next, total } = await readProgress(db);
    if (completeAt !== null) return completeAt;
    const read = total ? Math.floor((next / total) * 100) : 0;
    throw new Error(`The copy of GEMI is still being made (${read}% read)`);
  }

  async function records(rows: Row[]): Promise<GemiCompany[]> {
    if (!rows.length) return [];
    const shared = await loadDictionary();
    return rows.map((row) => {
      if (row.read_at) noteLookupAge(Number(row.read_at));
      // Parsed again, which puts back the empty fields left out.
      return gemiCompanySchema.parse(unpack(row.record, shared));
    });
  }

  async function byName(
    name: string,
    legalTypes: readonly number[],
  ): Promise<GemiCompany[]> {
    const asked = nameReadings(name).filter(Boolean);
    if (!asked.length) return [];
    const whole = asked.map((reading) => wholeName(reading));
    const wanted = legalTypes.length
      ? `AND c.legal_type IN (${legalTypes.map(() => "?").join(", ")})`
      : "";
    // The whole name, then those with its words as spelled, then names
    // starting with it, then those with every word begun, so that neither a
    // common word nor a short name crowds out the company asked for.
    const found = await Promise.all(
      [
        whole.map((word) => `"${word}"`),
        [
          spelledWords(name)
            .map((word) => `"${word}"`)
            .join(" AND "),
        ],
        whole.map((word) => `"${word}"*`),
        asked.map(
          (reading) =>
            `(${reading
              .split(" ")
              .map((word) => `"${word}"*`)
              .join(" AND ")})`,
        ),
      ].map((any) =>
        db.read(
          `SELECT ${RECORD} FROM company_name
            JOIN company c ON c.ar_gemi = company_name.rowid
            WHERE company_name MATCH ? ${wanted} LIMIT ${MAX_RESULTS}`,
          [any.join(" OR "), ...legalTypes],
        ),
      ),
    );
    const rows = new Map(found.flat().map((row) => [Number(row.ar_gemi), row]));
    return records([...rows.values()].slice(0, MAX_RESULTS));
  }

  return {
    async searchCompanies({ afm, name, legalTypes = [] }: GemiCompanySearch) {
      let companies: GemiCompany[];
      if (afm !== undefined) {
        companies = await records(
          await db.read(
            `SELECT ${RECORD} FROM company c WHERE c.afm = ? LIMIT ${MAX_RESULTS}`,
            [Number(afm)],
          ),
        );
        if (!companies.length) await complete();
      } else if (name !== undefined) {
        await complete();
        companies = await byName(name, legalTypes);
      } else {
        throw new Error("The copy of GEMI is searched by tax ID or name");
      }
      return {
        searchMetadata: {
          // Full means there may be more; how many more is not counted.
          totalCount:
            companies.length + Number(companies.length === MAX_RESULTS),
          resultsOffset: 0,
          resultsSize: companies.length,
        },
        searchResults: companies,
      };
    },

    async listMetadata(list) {
      const entries = await readList(db, list);
      if (!entries) throw new Error(NOT_INDEXED);
      return entries;
    },

    async listCompanies(filters, page) {
      if (!(await filtersReady(db))) throw new Error(NOT_INDEXED);
      await complete();
      const { numbers, ...counted } = await filteredNumbers(db, filters, page);
      const found = numbers.length
        ? await records(
            await db.read(
              `SELECT ${RECORD} FROM company c WHERE c.ar_gemi IN (${numbers.map(() => "?").join(", ")})
                ORDER BY c.ar_gemi DESC`,
              numbers,
            ),
          )
        : [];
      return { companies: found, ...counted };
    },

    async getCompany(arGemi) {
      const [company] = await records(
        await db.read(`SELECT ${RECORD} FROM company c WHERE c.ar_gemi = ?`, [
          arGemi,
        ]),
      );
      if (!company) await complete();
      return company ?? null;
    },

    async getCompanyDocuments(arGemi) {
      const [kept] = await db.read(
        "SELECT record, read_at FROM filing WHERE ar_gemi = ?",
        [arGemi],
      );
      const readAt = Number(kept?.read_at);
      const keptList = async () => {
        noteLookupAge(readAt);
        return unpack(kept!.record, await loadDictionary()) as GemiDocumentSet;
      };
      if (kept && now() - readAt < FILINGS_FRESH_MS) return keptList();
      try {
        if (!live) throw new Error("no GEMI key is set for filings");
        const documents = await within(
          live.getCompanyDocuments(arGemi),
          FILINGS_WAIT_MS,
        );
        await keep(db, arGemi, documents, await loadDictionary(), now());
        return documents;
      } catch (error) {
        if (kept) return keptList();
        throw error;
      }
    },

    async peopleLookup() {
      const completeAt = await complete();
      const asOf = new Date(completeAt).toISOString();
      const [oldest] = await db.read("SELECT min(read_at) AS at FROM stretch");
      return {
        header: {
          next: 0,
          total: 0,
          startedAt: asOf,
          completeAsOf: new Date(Number(oldest?.at)).toISOString(),
        },
        async candidates(name) {
          // Whole words, as namesPerson (people-lookup.ts) then checks them.
          const match = readings(name)
            .map((reading) =>
              reading.split(" ").filter((word) => word.length > 1),
            )
            .filter((words) => words.length)
            .map((words) => `(${words.map((w) => `"${w}"`).join(" AND ")})`);
          if (!match.length) return [];
          // Branches repeat their company's people; their numbers end in more
          // than 000. The newest first, as in the published lookup.
          const rows = await db.read(
            `SELECT rowid AS ar_gemi FROM company_person
              WHERE company_person MATCH ? AND rowid % 1000 = 0
              ORDER BY rowid DESC LIMIT ${MAX_CANDIDATES}`,
            [match.join(" OR ")],
          );
          return rows.map((row) => Number(row.ar_gemi));
        },
      };
    },
  };
}

async function keep(
  db: Database,
  arGemi: number,
  documents: GemiDocumentSet,
  dictionary: Uint8Array,
  readAt: number,
) {
  await db
    .write([
      {
        sql: "INSERT OR REPLACE INTO filing (ar_gemi, record, read_at) VALUES (?, ?, ?)",
        args: [arGemi, pack(documents, dictionary), readAt],
      },
    ])
    // The answer is good even if it could not be kept.
    .catch(() => {});
}

async function within<T>(request: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(new Error(`GEMI did not answer within ${ms / 1000} seconds`)),
      ms,
    );
  });
  try {
    return await Promise.race([request, late]);
  } finally {
    clearTimeout(timer);
    request.catch(() => {});
  }
}
