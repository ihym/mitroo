// The people lookup: which companies to ask GEMI about when looking for a
// person. GEMI cannot search by person, so a nightly job reads the register
// (scripts/update-people-lookup.ts) and publishes this file. It holds no
// names. Each pair of a surname and another word of a name becomes a code
// that several pairs share, and the file lists the companies under each code.
// Only GEMI's own record then says whether a company names the person.

import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import type { GemiCompany } from "@mitroo/sources/gemi";
import { z } from "zod";
import { readings } from "./text";

/**
 * The published file. Its number goes up when the codes or the layout change,
 * so an older mitroo keeps finding the file it can read.
 */
export const LOOKUP_ASSET = "people-lookup-2.bin";
/**
 * Few enough that a code holds several companies on average, which keeps it
 * from pointing at one person, and enough that a search asks GEMI about few.
 */
const CODES = 262_144;
/** Companies' GEMI numbers end in 000; the last digits number branches. */
export const BRANCHES = 1_000;

const headerSchema = z.object({
  /** Where in the register the next reading starts. */
  next: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  /** When the reading now under way began. */
  startedAt: z.string(),
  /** When the last complete reading began; null until there is one. */
  completeAsOf: z.string().nullable(),
});
export type LookupHeader = z.infer<typeof headerSchema>;

/** One code and one company, as parallel lists: there are about 2 million. */
export interface LookupEntries {
  codes: number[];
  companies: number[];
}

export interface PeopleLookup {
  header: LookupHeader;
  /** GEMI numbers of companies that may name the person, newest first. */
  candidates(name: string): number[];
  entries(): LookupEntries;
}

/** A name's words in each way it reads, without initials. */
function wordLists(name: string): string[][] {
  return readings(name).map((reading) =>
    reading.split(" ").filter((word) => word.length > 1),
  );
}

function codeOf(one: string, other: string): number {
  return (
    createHash("sha256")
      .update([one, other].sort().join(" "))
      .digest()
      .readUInt32BE(0) % CODES
  );
}

/**
 * The codes a name is filed under. GEMI writes the surname first, then the
 * first name and often the father's, in no fixed order. Two first names
 * without a surname fit thousands of people, so they get no code. Four words
 * or a hyphen mean the surname may be two words, and either finds the name.
 */
export function codesOf(personName: string): Set<number> {
  const codes = new Set<number>();
  const double = /^\s*\S+\s*-/.test(personName);
  for (const words of wordLists(personName)) {
    const surnames = double || words.length > 3 ? 2 : 1;
    for (let s = 0; s < surnames; s++) {
      for (let other = s + 1; other < words.length; other++) {
        codes.add(codeOf(words[s]!, words[other]!));
      }
    }
  }
  return codes;
}

/** Whether a name has the two whole words a search needs. */
export function isFullName(name: string): boolean {
  return wordLists(name).some((words) => words.length > 1);
}

/** Whether a name in GEMI holds every word asked for, in any order. */
export function namesPerson(personName: string, asked: string): boolean {
  const held = wordLists(personName);
  return wordLists(asked).some(
    (words) =>
      words.length > 0 &&
      held.some((all) => words.every((word) => all.includes(word))),
  );
}

/**
 * Whether the name fits only by the father's, which GEMI writes last: of those
 * called "ΠΑΠΑΔΟΠΟΥΛΟΣ … ΓΕΩΡΓΙΟΣ", more are a Γεώργιος's sons than are
 * called that (checked 1 January 2027).
 */
export function namesFather(personName: string, asked: string): boolean {
  const fits = wordLists(asked).flatMap((words) =>
    wordLists(personName)
      .filter((all) => words.every((word) => all.includes(word)))
      .map((all) => {
        const own = all.slice(0, -1);
        if (all.length < 3 || words.every((word) => own.includes(word))) {
          return false;
        }
        // With the father's name given too, it comes last, or the surname does.
        const end = words.at(-1);
        return words.length < 3 || (end !== all.at(-1) && end !== all[0]);
      }),
  );
  return fits.length > 0 && fits.every(Boolean);
}

/**
 * Whether two names as GEMI writes them can be one person's: word for word,
 * since a father and a son often swap the last two. One may lack the father's.
 */
export function sameWrittenName(one: string, other: string): boolean {
  return wordLists(one).some((words) =>
    wordLists(other).some((others) => {
      const shared = Math.min(words.length, others.length);
      return (
        shared > 1 &&
        words.slice(0, shared).join(" ") === others.slice(0, shared).join(" ")
      );
    }),
  );
}

export function entriesOf(companies: GemiCompany[]): LookupEntries {
  const entries: LookupEntries = { codes: [], companies: [] };
  for (const company of companies) {
    // A branch repeats its company's people. Its number tells it too, since
    // GEMI does not mark every one as a branch.
    if (company.isBranch || company.arGemi % BRANCHES) continue;
    const codes = new Set<number>();
    for (const { personName } of company.persons ?? []) {
      if (personName) for (const code of codesOf(personName)) codes.add(code);
    }
    for (const code of codes) {
      entries.codes.push(code);
      entries.companies.push(company.arGemi);
    }
  }
  return entries;
}

// The layout, gzipped: the header's length and its JSON, padded to 4 bytes;
// how many companies each code has; then the companies, code after code, as
// GEMI numbers without the branch digits. Numbers are little-endian 32-bit,
// which is how every platform Node runs mitroo on keeps them.

export function encodeLookup(
  header: LookupHeader,
  { codes, companies }: LookupEntries,
): Buffer {
  const starts = new Uint32Array(CODES + 1);
  for (const code of codes) starts[code + 1]!++;
  const counts = starts.slice(1);
  for (let code = 0; code < CODES; code++) starts[code + 1]! += starts[code]!;
  const numbers = new Uint32Array(codes.length);
  for (let i = 0; i < codes.length; i++) {
    const number = companies[i]! / BRANCHES;
    if (!Number.isInteger(number) || number >= 2 ** 32) {
      throw new Error("A company's GEMI number does not fit the lookup.");
    }
    numbers[starts[codes[i]!]!++] = number;
  }
  let json = JSON.stringify(header);
  json = json.padEnd(Math.ceil(json.length / 4) * 4);
  return gzipSync(
    Buffer.concat([
      Buffer.from(new Uint32Array([json.length]).buffer),
      Buffer.from(json, "latin1"),
      Buffer.from(counts.buffer),
      Buffer.from(numbers.buffer),
    ]),
    { level: 9 },
  );
}

/** Larger than the register could fill, and small enough to hold. */
const MAX_BYTES = 200 * 1024 * 1024;

export function decodeLookup(file: Uint8Array): PeopleLookup {
  // Copied, so the numbers sit where 32-bit arrays may start.
  const { buffer } = new Uint8Array(
    gunzipSync(file, { maxOutputLength: MAX_BYTES }),
  );
  const jsonLength = new Uint32Array(buffer, 0, 1)[0]!;
  const header = headerSchema.parse(
    JSON.parse(Buffer.from(buffer, 4, jsonLength).toString("latin1")),
  );
  const counts = new Uint32Array(buffer, 4 + jsonLength, CODES);
  const numbers = new Uint32Array(buffer, 4 + jsonLength + CODES * 4);
  const starts = new Uint32Array(CODES + 1);
  for (let code = 0; code < CODES; code++) {
    starts[code + 1] = starts[code]! + counts[code]!;
  }
  if (starts[CODES] !== numbers.length) {
    throw new Error("The people lookup is cut short.");
  }
  const under = (code: number) =>
    numbers.subarray(starts[code]!, starts[code + 1]!);

  return {
    header,
    candidates(name) {
      const found = new Set<number>();
      for (const words of wordLists(name)) {
        // Any word may be the surname. A company naming the person is then
        // under its code with each other word, so more words leave fewer.
        for (const [s, surname] of words.entries()) {
          const others = words.filter((_, i) => i !== s);
          if (!others.length) continue;
          const [first, ...rest] = others.map((o) => under(codeOf(surname, o)));
          const sets = rest.map((list) => new Set(list));
          for (const number of first!) {
            if (sets.every((set) => set.has(number))) found.add(number);
          }
        }
      }
      return [...found].sort((a, b) => b - a).map((n) => n * BRANCHES);
    },
    entries() {
      const entries: LookupEntries = { codes: [], companies: [] };
      for (let code = 0; code < CODES; code++) {
        for (const number of under(code)) {
          entries.codes.push(code);
          entries.companies.push(number * BRANCHES);
        }
      }
      return entries;
    },
  };
}
