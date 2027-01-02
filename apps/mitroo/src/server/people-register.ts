// Reads GEMI's register for the people lookup, the surname list and the
// companies' names, a part at a time. The job in .github/workflows/people-lookup.yml runs it every night;
// mitroo itself only downloads the result. People's names stay in memory: they
// are never written down or logged, since anyone can read that job's logs and
// files. Surnames that several people share are the one exception.

import { GEMI_SOLE_TRADER, type GemiCompany } from "@mitroo/sources/gemi";
import {
  entriesOf,
  type LookupEntries,
  type LookupHeader,
} from "./people-lookup";
import type { NamesPart } from "./company-names";
import { registerPages, type Register } from "./register-pages";
import { sharedSurnames } from "./surnames";

/** Read again from the last part's end, in case companies left GEMI since. */
const OVERLAP = 50;
/** The newest companies, read every night: about three weeks' worth. */
const NEWEST = 600;

export interface LookupPart {
  header: LookupHeader;
  entries: LookupEntries;
}

export async function readPart({
  gemi,
  last,
  pages,
  onPage,
  sleep,
  now = Date.now,
}: {
  gemi: Register;
  /** What the parts before this one left, or null to start afresh. */
  last: LookupPart | null;
  pages: number;
  onPage?: (read: number, total: number) => void;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}): Promise<LookupPart & { surnames: string[]; names: NamesPart[] }> {
  // A sole trader lists no people: the company's name is the person's, and
  // GEMI searches those itself. They are two thirds of the register.
  const readPage = await registerPages({
    gemi,
    without: [GEMI_SOLE_TRADER],
    sleep,
    now,
  });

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
  const parts = partOf(read, from === 0, done);
  entries = replace(entries, parts);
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
      const last = partOf(newest, false, true);
      entries = replace(entries, last);
      parts.push(...last);
    } catch {
      // They wait for tomorrow; the part itself is still worth keeping.
    }
  }

  // GEMI answering without its people would empty the lookup unnoticed.
  if (last && entries.codes.length < last.entries.codes.length * 0.9) {
    throw new Error("The lookup lost over a tenth of its entries.");
  }
  return { header, entries, surnames: sharedSurnames(read), names: parts };
}

/**
 * What was just read, and the stretch of the register it is all of. One part,
 * or none when nothing was read.
 */
function partOf(
  read: GemiCompany[],
  fromStart: boolean,
  toEnd: boolean,
): NamesPart[] {
  if (!read.length) return [];
  return [
    {
      // A page may repeat companies the one before it held.
      companies: [
        ...new Map(read.map((company) => [company.arGemi, company])).values(),
      ],
      first: fromStart ? 0 : read[0]!.arGemi,
      last: toEnd ? Number.MAX_SAFE_INTEGER : read.at(-1)!.arGemi,
    },
  ];
}

/**
 * Puts what was just read in place of all that was known between its first
 * and last company, so companies and people no longer in GEMI go.
 */
function replace(
  { codes, companies }: LookupEntries,
  [part]: NamesPart[],
): LookupEntries {
  if (!part) return { codes, companies };
  const { first, last } = part;
  const fresh = entriesOf(part.companies);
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
