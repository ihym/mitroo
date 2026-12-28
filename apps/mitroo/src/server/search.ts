// Finding companies by name: GEMI when a key is configured, otherwise the
// contractors named in KIMDIS contracts.

import { normalizeAfm } from "@mitroo/sources/afm";
import type { GemiClient } from "@mitroo/sources/gemi";
import type { KimdisClient } from "@mitroo/sources/kimdis";
import { GEMI_KEY_HELP } from "../shared/gemi-key";
import type { CompanyMatch, CompanySearch } from "../shared/search";
import { describeError } from "./errors";
import type { Sources } from "./sources";
import { readings } from "./text";

/** Enough to choose from in a list or an elicitation form. */
const MAX_MATCHES = 10;

/**
 * How long a name search waits for GEMI before searching KIMDIS instead:
 * overloaded, GEMI took 52 to 56 seconds (checked 20 November 2026), close
 * to the time a client waits for a tool, and KIMDIS still needs a few. The
 * GEMI search goes on, so its answer is cached for the next try.
 */
const GEMI_DEADLINE_MS = 25_000;

export async function findCompanies(
  sources: Sources,
  name: string,
): Promise<CompanySearch> {
  let gemiError: string | null = null;
  if (sources.gemi) {
    const wait = sources.gemiWait(GEMI_DEADLINE_MS);
    const gemi = findInGemi(sources.gemi, name).then((matches) => {
      sources.gemiAnswered(true);
      return matches;
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<"late">((resolve) => {
      timer = setTimeout(() => resolve("late"), wait);
    });
    try {
      const matches = await Promise.race([gemi, late]);
      if (matches !== "late") {
        return {
          view: "search",
          query: name,
          source: "gemi",
          gemiError,
          matches,
        };
      }
      sources.gemiAnswered(false);
      gemiError = `GEMI did not answer within ${wait / 1000} seconds${
        wait < GEMI_DEADLINE_MS
          ? ", having missed its deadline a moment ago"
          : ""
      }`;
      // Still running for the cache; its outcome no longer matters here.
      gemi.catch(() => {});
    } catch (error) {
      gemiError = describeError(error);
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    view: "search",
    query: name,
    source: "kimdis",
    gemiError,
    matches: await findInKimdis(sources.kimdis, name),
  };
}

export function describeSearch(search: CompanySearch): string {
  const origin =
    search.source === "gemi"
      ? "GEMI register"
      : search.gemiError
        ? `KIMDIS contractors, since ${search.gemiError}; companies without public contracts are missing, so search again later for the full register`
        : "KIMDIS contractors (GEMI search needs an API key, so companies without public contracts are missing)";
  const noKey = search.source === "kimdis" && !search.gemiError;
  if (!search.matches.length) {
    return `No company matches "${search.query}" in the ${origin}.${noKey ? ` ${GEMI_KEY_HELP}` : ""}`;
  }
  return [
    `Matches from the ${origin}:`,
    ...search.matches.map(
      (match) =>
        `- ${match.name}, ΑΦΜ ${match.afm}${match.detail ? ` (${match.detail})` : ""}`,
    ),
    ...(noKey ? [GEMI_KEY_HELP] : []),
  ].join("\n");
}

async function findInGemi(
  gemi: GemiClient,
  name: string,
): Promise<CompanyMatch[]> {
  // GEMI's name search is fuzzy and sorted by GEMI number, so ΣΚΡΟΥΤΖ also
  // brings Σ.ΚΡΟΜΜΥΔΑΣ, ahead of Skroutz itself. Read a full page and rank
  // it here: whole name first, then names starting with it, then containing.
  const { searchResults } = await gemi.searchCompanies({ name });
  const queries = readings(name);
  const ranked = new Map<string, { match: CompanyMatch; rank: number }>();
  for (const company of searchResults) {
    // A branch has its company's tax ID and adds nothing to choose from.
    if (!company.afm || company.isBranch || ranked.has(company.afm)) continue;
    const titles = company.coTitlesEl ?? [];
    const latin = [...(company.coNamesEn ?? []), ...(company.coTitlesEn ?? [])];
    const names = [company.coNameEl, ...titles, ...latin];
    const ranks: number[] = names.map((other) => matchRank(queries, other));
    const rank = Math.min(...ranks);
    // Show the trading name, which people know a firm by, and the name that
    // matched when it was neither: the model cannot tell otherwise why a
    // match came first.
    const matched = ranks.indexOf(rank);
    const title = titles.find((other) => other !== company.coNameEl);
    const via =
      rank < 3 && ranks[0]! > rank && matched > titles.length
        ? `με λατινικά ${names[matched]}`
        : null;
    ranked.set(company.afm, {
      rank,
      match: {
        name: company.coNameEl,
        afm: company.afm,
        detail:
          [
            title && `διακριτικός τίτλος ${title}`,
            via,
            rank === 3 ? "παρόμοια γραφή" : null,
            company.status?.descr,
            company.municipality?.descr,
          ]
            .filter(Boolean)
            .join(", ") || null,
      },
    });
  }
  const sorted = [...ranked.values()].sort((a, b) => a.rank - b.rank);
  // Similar spellings only when nothing contains the name: they bring in
  // unrelated firms, sole traders under their own names among them.
  const best = sorted.some((entry) => entry.rank < 3)
    ? sorted.filter((entry) => entry.rank < 3)
    : sorted;
  return best.slice(0, MAX_MATCHES).map(({ match }) => match);
}

/**
 * 0 for the whole name, 1 for a name starting with the query, 2 for one
 * containing it (spaces aside), 3 for none, comparing Latin readings.
 */
function matchRank(queries: string[], name: string): number {
  let best = 3;
  for (const other of readings(name)) {
    for (const query of queries) {
      const rank =
        other === query
          ? 0
          : other.startsWith(query)
            ? 1
            : other.includes(query) ||
                other.replaceAll(" ", "").includes(query.replaceAll(" ", ""))
              ? 2
              : 3;
      best = Math.min(best, rank);
    }
  }
  return best;
}

async function findInKimdis(
  kimdis: KimdisClient,
  name: string,
): Promise<CompanyMatch[]> {
  // KIMDIS caps contractor names in searches at 30 characters.
  const page = await kimdis.searchContracts({
    contractorName: name.slice(0, 30),
  });
  const queries = readings(name);
  const found = new Map<string, CompanyMatch>();
  for (const contract of page.content) {
    // Joint contracts list every partner, so keep only the names that match.
    for (const member of contract.contractingDataDetails
      ?.contractingMembersDataList ?? []) {
      const afm = member.vatNumber && normalizeAfm(member.vatNumber);
      if (afm && member.name && matchRank(queries, member.name) < 3) {
        found.set(afm, { name: member.name, afm, detail: null });
      }
    }
  }
  return [...found.values()].slice(0, MAX_MATCHES);
}
