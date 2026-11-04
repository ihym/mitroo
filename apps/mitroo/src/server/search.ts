// Finding companies by name: GEMI when a key is configured, otherwise the
// contractors named in KIMDIS contracts.

import { normalizeAfm } from "@mitroo/sources/afm";
import type { GemiClient } from "@mitroo/sources/gemi";
import type { KimdisClient } from "@mitroo/sources/kimdis";
import type { CompanyMatch, CompanySearch } from "../shared/search";
import type { Sources } from "./sources";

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
  const { searchResults } = await gemi.searchCompanies({
    name,
    size: MAX_MATCHES,
  });
  return searchResults.flatMap((company) =>
    company.afm
      ? [
          {
            name: company.coNameEl,
            afm: company.afm,
            detail:
              [company.status?.descr, company.municipality?.descr]
                .filter(Boolean)
                .join(", ") || null,
          },
        ]
      : [],
  );
}

async function findInKimdis(
  kimdis: KimdisClient,
  name: string,
): Promise<CompanyMatch[]> {
  // KIMDIS caps contractor names in searches at 30 characters.
  const page = await kimdis.searchContracts({
    contractorName: name.slice(0, 30),
  });
  const query = foldName(name);
  const found = new Map<string, CompanyMatch>();
  for (const contract of page.content) {
    // Joint contracts list every partner, so keep only the names that match.
    for (const member of contract.contractingDataDetails
      ?.contractingMembersDataList ?? []) {
      const afm = member.vatNumber && normalizeAfm(member.vatNumber);
      if (afm && member.name && foldName(member.name).includes(query)) {
        found.set(afm, { name: member.name, afm, detail: null });
      }
    }
  }
  return [...found.values()].slice(0, MAX_MATCHES);
}

/** Upper case without accents, so "Σκρουτζ" matches "ΣΚΡΟΎΤΖ". */
function foldName(name: string): string {
  return name.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();
}
