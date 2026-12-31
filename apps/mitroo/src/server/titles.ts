// Looking for words in titles and documents, whatever their endings.

import { stem } from "./text";

/** The words of a search, in any grammatical form. */
export function searchStems(text = ""): string[] {
  return text.trim().split(/\s+/).filter(Boolean).map(stem);
}

/**
 * The word to ask KIMDIS for, which finds one run of letters: "προμήθεια
 * καυσίμων" misses "προμήθειας υγρών καυσίμων". So it is asked for the word
 * that `count` finds least, and the others are looked for in what it brings.
 */
export async function rarestStem(
  stems: string[],
  count: (stem: string) => Promise<number>,
): Promise<string | undefined> {
  if (stems.length < 2) return stems[0];
  let rarest: { stem: string; found: number } | undefined;
  for (const stem of stems) {
    const found = await count(stem);
    if (!rarest || found < rarest.found) rarest = { stem, found };
  }
  return rarest?.stem;
}
