// Finding companies by name: GEMI when a key is configured, otherwise the
// contractors named in KIMDIS contracts.

import { normalizeAfm } from "@mitroo/sources/afm";
import type { GemiClient } from "@mitroo/sources/gemi";
import type { KimdisClient } from "@mitroo/sources/kimdis";
import type { CompanyMatch, CompanySearch } from "../shared/search";
import type { Sources } from "./sources";
import { fold } from "./text";

/** Enough to choose from in a list or an elicitation form. */
const MAX_MATCHES = 10;

export async function findCompanies(
  sources: Sources,
  name: string,
): Promise<CompanySearch> {
  return {
    view: "search",
    query: name,
    source: sources.gemi ? "gemi" : "kimdis",
    matches: sources.gemi
      ? await findInGemi(sources.gemi, name)
      : await findInKimdis(sources.kimdis, name),
  };
}

export function describeSearch(search: CompanySearch): string {
  const origin =
    search.source === "gemi"
      ? "GEMI register"
      : "KIMDIS contractors (GEMI search needs an API key, so companies without public contracts are missing)";
  if (!search.matches.length) {
    return `No company matches "${search.query}" in the ${origin}.`;
  }
  return [
    `Matches from the ${origin}:`,
    ...search.matches.map(
      (match) =>
        `- ${match.name}, ΑΦΜ ${match.afm}${match.detail ? ` (${match.detail})` : ""}`,
    ),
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
  const query = fold(name);
  const ranked = new Map<string, { match: CompanyMatch; rank: number }>();
  for (const company of searchResults) {
    // A branch has its company's tax ID and adds nothing to choose from.
    if (!company.afm || company.isBranch || ranked.has(company.afm)) continue;
    const names = [
      company.coNameEl,
      ...(company.coTitlesEl ?? []),
      ...(company.coNamesEn ?? []),
      ...(company.coTitlesEn ?? []),
    ];
    const ranks: number[] = names.map((other) => {
      const folded = fold(other);
      return folded === query
        ? 0
        : folded.startsWith(query)
          ? 1
          : folded.includes(query)
            ? 2
            : 3;
    });
    const rank = Math.min(...ranks);
    // Say which name matched when it is not the legal one, or the model
    // cannot tell why the match came first.
    const matched = names[ranks.indexOf(rank)];
    const via =
      rank < 3 && ranks[0]! > rank && matched ? `trades as ${matched}` : null;
    ranked.set(company.afm, {
      rank,
      match: {
        name: company.coNameEl,
        afm: company.afm,
        detail:
          [
            via,
            rank === 3 ? "similar spelling" : null,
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

async function findInKimdis(
  kimdis: KimdisClient,
  name: string,
): Promise<CompanyMatch[]> {
  // KIMDIS caps contractor names in searches at 30 characters.
  const page = await kimdis.searchContracts({
    contractorName: name.slice(0, 30),
  });
  const query = fold(name);
  const found = new Map<string, CompanyMatch>();
  for (const contract of page.content) {
    // Joint contracts list every partner, so keep only the names that match.
    for (const member of contract.contractingDataDetails
      ?.contractingMembersDataList ?? []) {
      const afm = member.vatNumber && normalizeAfm(member.vatNumber);
      if (afm && member.name && fold(member.name).includes(query)) {
        found.set(afm, { name: member.name, afm, detail: null });
      }
    }
  }
  return [...found.values()].slice(0, MAX_MATCHES);
}
