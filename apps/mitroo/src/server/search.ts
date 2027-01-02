// Finding companies by name: in the names file (company-names.ts) and, when a
// key is configured, in GEMI; without either, among the contractors named in
// KIMDIS contracts.

import { normalizeAfm } from "@mitroo/sources/afm";
import { GEMI_SOLE_TRADER, type GemiCompany } from "@mitroo/sources/gemi";
import type { KimdisClient } from "@mitroo/sources/kimdis";
import { GEMI_KEY_HELP } from "../shared/gemi-key";
import type { CompanyMatch, CompanySearch } from "../shared/search";
import { describeError } from "./errors";
import type { Gemi, Sources } from "./sources";
import { nameReadings, nameSpelling } from "./text";

/** Enough to choose from in a list or an elicitation form. */
const MAX_MATCHES = 20;
/** The rank of a name with the query's words in another order. */
const REORDERED = 6;
/** The rank of a name that neither spells nor sounds like the query. */
const SIMILAR = 7;

/**
 * How long a name search waits for GEMI before searching KIMDIS instead:
 * overloaded, GEMI took 52 to 56 seconds (checked 20 November 2026), close
 * to the time a client waits for a tool, and KIMDIS still needs a few. The
 * GEMI search goes on, so its answer is cached for the next try.
 */
const GEMI_DEADLINE_MS = 25_000;

/**
 * How long GEMI gets to add to what the names file found: it mostly answers a
 * search in 2 to 4 seconds (2 January 2027).
 */
const GEMI_BESIDE_NAMES_MS = 8_000;

export async function findCompanies(
  sources: Sources,
  name: string,
): Promise<CompanySearch> {
  const { gemi } = sources;
  const afm = normalizeAfm(name);
  const started = Date.now();
  const live = gemi && askGemi(sources, gemi, afm ? { afm } : { name });
  const held =
    (!afm && (await sources.companyNames?.search(name).catch(() => null))) ||
    null;
  const namesDownloading = held === "downloading";
  const names = held === "downloading" ? null : held;
  const known = names ? rankCompanies(names, name) : [];
  const found = known.some(({ rank }) => rank < SIMILAR);

  const answer = live && (await live(started, found));
  const gemiError = answer && "error" in answer ? answer.error : null;
  if (known.length || (answer && "companies" in answer)) {
    // GEMI adds sole traders, similar spellings and the newest companies.
    const companies = answer && "companies" in answer ? answer.companies : [];
    return {
      view: "search",
      query: name,
      source: "gemi",
      gemiError,
      longNamesMissing: !afm && !names && Boolean(gemi?.comparesWholeNames),
      namesDownloading,
      soleTradersMissing: !(answer && "companies" in answer),
      ...listed(bestOf(rankCompanies([...companies, ...(names ?? [])], name))),
    };
  }
  return {
    view: "search",
    query: name,
    source: "kimdis",
    gemiError,
    longNamesMissing: false,
    namesDownloading,
    soleTradersMissing: false,
    ...listed(await findInKimdis(sources.kimdis, name)),
  };
}

/** Asks GEMI at once; how long to wait for it is known only later. */
function askGemi(
  sources: Sources,
  gemi: Gemi,
  search: { afm: string } | { name: string },
) {
  const usual = sources.gemiWait(GEMI_DEADLINE_MS);
  const asked = gemi.searchCompanies(search).then(
    ({ searchResults }) => {
      sources.gemiAnswered(true);
      return { companies: searchResults };
    },
    (error: unknown) => ({ error: describeError(error) }),
  );
  return async (started: number, besideNames: boolean) => {
    const wait = besideNames ? Math.min(usual, GEMI_BESIDE_NAMES_MS) : usual;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<"late">((resolve) => {
      timer = setTimeout(
        () => resolve("late"),
        Math.max(0, started + wait - Date.now()),
      );
    });
    // Left running when late, so its answer is cached for the next try.
    const answer = await Promise.race([asked, late]);
    clearTimeout(timer);
    if (answer !== "late") return answer;
    // Only its whole deadline says GEMI is down.
    if (wait === usual) sources.gemiAnswered(false);
    return {
      error: `GEMI did not answer within ${wait / 1000} seconds${
        usual < GEMI_DEADLINE_MS
          ? ", having missed its deadline a moment ago"
          : ""
      }`,
    };
  };
}

export function describeSearch(search: CompanySearch): string {
  const origin =
    search.source === "gemi"
      ? "GEMI register"
      : search.gemiError
        ? `KIMDIS contractors, since ${search.gemiError}; companies without public contracts are missing, so search again later for the full register`
        : search.namesDownloading
          ? "KIMDIS contractors"
          : "KIMDIS contractors (GEMI search needs an API key, so companies without public contracts are missing)";
  const missing = search.namesDownloading
    ? "mitroo is still downloading the list of company names, which takes a minute the first time, so companies are missing here. Search again in a minute."
    : search.longNamesMissing
      ? `GEMI compares whole names, so a company with a much longer name than "${search.query}" may be missing. If the right one is not here, search again with more words of its name, asking the person for them if need be.`
      : search.soleTradersMissing
        ? search.gemiError
          ? `Sole traders and companies of the last days may be missing, since ${search.gemiError}.`
          : "Sole traders are missing: finding them needs a GEMI API key."
        : null;
  const noKey =
    search.source === "kimdis" && !search.gemiError && !search.namesDownloading;
  if (!search.matches.length) {
    return `No company matches "${search.query}" in the ${origin}.${missing ? ` ${missing}` : ""}${noKey ? ` ${GEMI_KEY_HELP}` : ""}`;
  }
  return [
    `Matches from the ${origin}:`,
    ...search.matches.map(
      (match) =>
        `- ${match.name}, ΑΦΜ ${match.afm}${match.detail ? ` (${match.detail})` : ""}`,
    ),
    ...(search.more
      ? ["More companies match: search with more of the name to see them."]
      : []),
    ...(missing ? [missing] : []),
    ...(noKey ? [GEMI_KEY_HELP] : []),
  ].join("\n");
}

interface Ranked {
  match: CompanyMatch;
  rank: number;
  tie: number;
}

/**
 * GEMI's name search is fuzzy and sorted by GEMI number, so ΣΚΡΟΥΤΖ also
 * brings Σ.ΚΡΟΜΜΥΔΑΣ, ahead of Skroutz itself. Everything found is ranked
 * here (matchRank); of names as close, active companies come first and sole
 * traders last.
 */
function rankCompanies(companies: GemiCompany[], name: string): Ranked[] {
  // A tax ID typed as the name finds its company.
  const afm = normalizeAfm(name);
  const ranked = new Map<string, Ranked>();
  for (const company of companies) {
    // A branch has its company's tax ID and adds nothing to choose from.
    if (!company.afm || company.isBranch || ranked.has(company.afm)) continue;
    const titles = company.coTitlesEl ?? [];
    const latin = [...(company.coNamesEn ?? []), ...(company.coTitlesEn ?? [])];
    const names = [company.coNameEl, ...titles, ...latin];
    const ranks: number[] = names.map((other) => matchRank(name, other));
    const rank = afm ? 0 : Math.min(...ranks);
    // Show the trading name, which people know a firm by, and the name that
    // matched when it was neither: the model cannot tell otherwise why a
    // match came first.
    const matched = ranks.indexOf(rank);
    const title = titles.find((other) => other !== company.coNameEl);
    const via =
      rank < SIMILAR && ranks[0]! > rank && matched > titles.length
        ? `με λατινικά ${names[matched]}`
        : null;
    ranked.set(company.afm, {
      rank,
      tie:
        (company.status?.descr === "Ενεργή" ? 0 : 2) +
        (company.legalType?.id === GEMI_SOLE_TRADER ? 1 : 0),
      match: {
        name: company.coNameEl,
        afm: company.afm,
        detail:
          [
            title && `διακριτικός τίτλος ${title}`,
            via,
            rank === SIMILAR ? "παρόμοια γραφή" : null,
            company.status?.descr,
            company.municipality?.descr,
          ]
            .filter(Boolean)
            .join(", ") || null,
      },
    });
  }
  return [...ranked.values()].sort((a, b) => a.rank - b.rank || a.tie - b.tie);
}

function bestOf(ranked: Ranked[]): CompanyMatch[] {
  // Similar spellings only when nothing contains the name: they bring in
  // unrelated firms, sole traders under their own names among them.
  const best = ranked.some((entry) => entry.rank < SIMILAR)
    ? ranked.filter((entry) => entry.rank < SIMILAR)
    : ranked;
  return best.map(({ match }) => match);
}

function listed(matches: CompanyMatch[]) {
  return {
    matches: matches.slice(0, MAX_MATCHES),
    more: matches.length > MAX_MATCHES,
  };
}

/**
 * 0 for the whole name, 1 for a name starting with it, 2 for one containing
 * it, all as spelled; 3 to 5 for the same by sound; REORDERED for its words in
 * any order; SIMILAR for none.
 */
function matchRank(query: string, name: string): number {
  const ranks = [SIMILAR];
  // GEMI joins two forms of a trading name: "Δ.Ε.Η. Α.Ε. ή Δ.Ε.Η.".
  for (const other of name.split(/\s+ή\s+/)) {
    // Whole words, so a short name is not found inside a longer one.
    const spelled = closeness(
      ` ${nameSpelling(query)} `,
      ` ${nameSpelling(other)} `,
    );
    if (spelled !== null) ranks.push(spelled);
    const pairs: [string, string][] = [
      [query, other],
      // Spaces aside: "open council" is OPENCOUNCIL. Read without them, since
      // letters on both sides of one may sound as one.
      [query.replace(/\s+/g, ""), other.replace(/\s+/g, "")],
    ];
    for (const [one, another] of pairs) {
      for (const sound of nameReadings(one)) {
        for (const otherSound of nameReadings(another)) {
          const close = closeness(sound, otherSound);
          if (close !== null) ranks.push(3 + close);
          const held = otherSound.split(" ");
          if (
            sound
              .split(" ")
              .every((word) => held.some((other) => other.startsWith(word)))
          ) {
            ranks.push(REORDERED);
          }
        }
      }
    }
  }
  return Math.min(...ranks);
}

function closeness(query: string, name: string): 0 | 1 | 2 | null {
  if (name === query) return 0;
  if (name.startsWith(query)) return 1;
  return name.includes(query) ? 2 : null;
}

async function findInKimdis(
  kimdis: KimdisClient,
  name: string,
): Promise<CompanyMatch[]> {
  const asked = normalizeAfm(name);
  const page = await kimdis.searchContracts(
    asked
      ? { vatNumber: asked }
      : // KIMDIS caps contractor names in searches at 30 characters.
        { contractorName: name.slice(0, 30) },
  );
  const found = new Map<string, CompanyMatch>();
  for (const contract of page.content) {
    // Joint contracts list every partner, so keep only the names that match.
    for (const member of contract.contractingDataDetails
      ?.contractingMembersDataList ?? []) {
      const afm = member.vatNumber && normalizeAfm(member.vatNumber);
      if (!afm || !member.name) continue;
      if (asked ? afm === asked : matchRank(name, member.name) < SIMILAR) {
        found.set(afm, { name: member.name, afm, detail: null });
      }
    }
  }
  return [...found.values()];
}
