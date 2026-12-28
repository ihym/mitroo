// Reads GEMI's register into the people lookup and the surname list, a part at
// a time. The job in .github/workflows/people-lookup.yml runs it every night;
// mitroo itself only downloads the result. People's names stay in memory: they
// are never written down or logged, since anyone can read that job's logs and
// files. Surnames that several people share are the one exception.

import {
  GEMI_SOLE_TRADER,
  type GemiClient,
  type GemiCompany,
} from "@mitroo/sources/gemi";
import {
  entriesOf,
  type LookupEntries,
  type LookupHeader,
} from "./people-lookup";
import { sharedSurnames } from "./surnames";

/** GEMI allows 8 requests a minute; 6 leave some for whoever has the key. */
const PAGE_EVERY_MS = 10_000;
/** Read again from the last part's end, in case companies left GEMI since. */
const OVERLAP = 50;
/** The newest companies, read every night: about three weeks' worth. */
const NEWEST = 600;
const MAX_FAILURES = 10;
const RETRY_MS = 60_000;

export interface LookupPart {
  header: LookupHeader;
  entries: LookupEntries;
}

export async function readPart({
  gemi,
  last,
  pages,
  onPage,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = Date.now,
}: {
  gemi: Pick<GemiClient, "listMetadata" | "scanCompanies">;
  /** What the parts before this one left, or null to start afresh. */
  last: LookupPart | null;
  pages: number;
  onPage?: (read: number, total: number) => void;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}): Promise<LookupPart & { surnames: string[] }> {
  // A sole trader lists no people: the company's name is the person's, and
  // GEMI searches those itself. They are two thirds of the register.
  const legalTypes = (await gemi.listMetadata("legalTypes"))
    .map((type) => Number(type.id))
    .filter((id) => id !== GEMI_SOLE_TRADER);
  if (!legalTypes.length) throw new Error("GEMI listed no legal forms.");

  async function readPage(offset: number) {
    for (let failures = 1; ; failures++) {
      const started = now();
      try {
        // By GEMI number, so new companies join at the end.
        const page = await gemi.scanCompanies({
          legalTypes,
          sortBy: "+arGemi",
          offset,
        });
        if (!page.companies.length) throw new Error("GEMI sent an empty page.");
        const numbers = page.companies.map((company) => company.arGemi);
        if (numbers.some((number, i) => i > 0 && number <= numbers[i - 1]!)) {
          throw new Error("GEMI's companies are not in order.");
        }
        await sleep(Math.max(0, PAGE_EVERY_MS - (now() - started)));
        return page;
      } catch (error) {
        if (failures >= MAX_FAILURES) throw error;
        await sleep(RETRY_MS);
      }
    }
  }

  let header: LookupHeader = last?.header ?? {
    next: 0,
    total: 0,
    startedAt: "",
    completeAsOf: null,
  };
  let entries = last?.entries ?? { codes: [], companies: [] };
  if (header.next === 0) {
    header = { ...header, startedAt: new Date(now()).toISOString() };
  }

  const read: GemiCompany[] = [];
  let offset = Math.max(0, header.next - OVERLAP);
  const from = offset;
  let done = false;
  for (let page = 0; page < pages && !done; page++) {
    let answer;
    try {
      answer = await readPage(offset);
    } catch (error) {
      // GEMI is down: keep what came, and the next part goes on from there.
      if (!read.length) throw error;
      break;
    }
    const { companies, count, total } = answer;
    read.push(...companies);
    offset += count;
    done = offset >= total;
    header = { ...header, next: offset, total };
    onPage?.(offset, total);
  }
  entries = replace(entries, read, from === 0, done);
  if (done) {
    header = { ...header, next: 0, completeAsOf: header.startedAt };
  } else if (header.completeAsOf) {
    const newest: GemiCompany[] = [];
    let at = Math.max(0, header.total - NEWEST);
    try {
      for (let end = false; !end;) {
        const { companies, count, total } = await readPage(at);
        newest.push(...companies);
        at += count;
        end = at >= total;
      }
      entries = replace(entries, newest, false, true);
    } catch {
      // They wait for tomorrow; the part itself is still worth keeping.
    }
  }

  // GEMI answering without its people would empty the lookup unnoticed.
  if (last && entries.codes.length < last.entries.codes.length * 0.9) {
    throw new Error("The lookup lost over a tenth of its entries.");
  }
  return { header, entries, surnames: sharedSurnames(read) };
}

/**
 * Puts what was just read in place of all that was known between its first
 * and last company, so companies and people no longer in GEMI go.
 */
function replace(
  { codes, companies }: LookupEntries,
  read: GemiCompany[],
  fromStart: boolean,
  toEnd: boolean,
): LookupEntries {
  if (!read.length) return { codes, companies };
  const first = fromStart ? 0 : read[0]!.arGemi;
  const last = toEnd ? Number.POSITIVE_INFINITY : read.at(-1)!.arGemi;
  // A page may repeat companies the one before it held.
  const fresh = entriesOf([
    ...new Map(read.map((company) => [company.arGemi, company])).values(),
  ]);
  const kept: LookupEntries = { codes: [], companies: [] };
  for (let i = 0; i < codes.length; i++) {
    if (companies[i]! >= first && companies[i]! <= last) continue;
    kept.codes.push(codes[i]!);
    kept.companies.push(companies[i]!);
  }
  return {
    codes: kept.codes.concat(fresh.codes),
    companies: kept.companies.concat(fresh.companies),
  };
}
