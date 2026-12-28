// The surname list: what a search for a person suggests when a surname looks
// misspelled. The people lookup cannot help there, since its codes do not
// turn back into names. The nightly job (people-register.ts) publishes this
// beside it: surnames alone, without first names or companies, and only those
// that several people in several companies share, so none points at a family.

import { gunzipSync, gzipSync } from "node:zlib";
import type { GemiCompany } from "@mitroo/sources/gemi";
import { fold, readings } from "./text";

/** The published file; its number goes up when the layout changes. */
export const SURNAMES_ASSET = "surnames-1.gz";
/** How many people, and how many companies, must share a surname. */
const SHARED_BY = 5;
const MAX_SUGGESTIONS = 5;
const MAX_BYTES = 20 * 1024 * 1024;

export interface SurnameList {
  /** Whole names to ask the person about; none when the name looks right. */
  suggest(name: string): string[];
}

/**
 * The surnames several people share among these companies, as GEMI spells
 * them. Counted in one reading of the register, so the rare ones never have
 * to be kept from one night to the next.
 */
export function sharedSurnames(companies: GemiCompany[]): string[] {
  const seen = new Map<
    string,
    { spelling: string; people: Set<string>; companies: Set<number> }
  >();
  for (const { arGemi, isBranch, persons } of companies) {
    if (isBranch) continue;
    for (const { personName } of persons ?? []) {
      // GEMI writes the surname first; a double one has a hyphen.
      const [first = "", ...rest] = (personName ?? "").trim().split(/\s+/);
      if (!rest.length) continue;
      for (const surname of first.split("-")) {
        const spelling = spell(surname);
        const sound = soundOf(spelling);
        if (!/^\p{L}{3,}$/u.test(spelling) || !sound) continue;
        const entry = seen.get(sound) ?? {
          spelling,
          people: new Set(),
          companies: new Set(),
        };
        entry.people.add(readings(personName!)[0]!);
        entry.companies.add(arGemi);
        seen.set(sound, entry);
      }
    }
  }
  return [...seen.values()]
    .filter(
      ({ people, companies: named }) =>
        people.size >= SHARED_BY && named.size >= SHARED_BY,
    )
    .map(({ spelling }) => spelling);
}

export function encodeSurnames(surnames: string[]): Buffer {
  // One spelling for each sound: a search goes by sound.
  const bySound = new Map(surnames.map((name) => [soundOf(name), name]));
  return gzipSync([...bySound.values()].sort().join("\n"), { level: 9 });
}

export function readSurnames(file: Uint8Array): string[] {
  const text = gunzipSync(file, { maxOutputLength: MAX_BYTES }).toString();
  return text ? text.split("\n") : [];
}

export function decodeSurnames(file: Uint8Array): SurnameList {
  const known = new Map(
    readSurnames(file).map((name) => [soundOf(name), name] as const),
  );
  return {
    suggest(name) {
      // The surname comes first, as find_person asks for it and GEMI has it.
      // Other words stay as they are: a first name is often a letter or two
      // from a surname, like Φίλιππος and Φιλίππου.
      const [surname = "", ...rest] = name.trim().split(/\s+/).map(spell);
      if (!rest.length) return [];
      if (readings(surname).some((sound) => known.has(sound))) return [];
      return closest(soundOf(surname), known).map((close) =>
        [close, ...rest].join(" "),
      );
    },
  };
}

function closest(sound: string, known: Map<string, string>): string[] {
  // One slip in a short name already makes another name.
  const most = sound.length < 4 ? 0 : sound.length < 7 ? 1 : 2;
  if (!most) return [];
  const close: { surname: string; slips: number }[] = [];
  for (const [other, surname] of known) {
    if (Math.abs(other.length - sound.length) > most) continue;
    const slips = slipsBetween(sound, other);
    if (slips <= most) close.push({ surname, slips });
  }
  return close
    .sort(
      (a, b) => a.slips - b.slips || a.surname.localeCompare(b.surname, "el"),
    )
    .slice(0, MAX_SUGGESTIONS)
    .map(({ surname }) => surname);
}

/** Letters missing, added, changed or swapped with the next one. */
function slipsBetween(a: string, b: string): number {
  let beforeLast: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      row[j] = Math.min(
        last[j]! + 1,
        row[j - 1]! + 1,
        last[j - 1]! + (same ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        row[j] = Math.min(row[j]!, beforeLast[j - 2]! + 1);
      }
    }
    beforeLast = last;
    last = row;
  }
  return last[b.length]!;
}

/** As GEMI writes it: capitals, and Greek letters all through a Greek word. */
function spell(word: string): string {
  return /\p{Script=Greek}/u.test(word)
    ? fold(word)
    : word.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();
}

function soundOf(word: string): string {
  return readings(word)[0]!;
}
