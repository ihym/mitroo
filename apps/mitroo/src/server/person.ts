// Finding the companies that name a person: directors, managers and partners
// through the people lookup, each one checked in GEMI, and sole traders by
// GEMI's own search. GEMI gives no identifier for a person, so a name in two
// companies is never taken for one person.

import {
  GEMI_SOLE_TRADER,
  type GemiClient,
  type GemiCompany,
} from "@mitroo/sources/gemi";
import { GEMI_KEY_HELP } from "../shared/gemi-key";
import type { PersonMatch, PersonSearch } from "../shared/person";
import type { CompanyMatch } from "../shared/search";
import { describeError } from "./errors";
import { shareOf } from "./ownership";
import { isFullName, namesPerson } from "./people-lookup";
import type { LoadLookup, LoadSurnames } from "./people-lookup-file";
import type { Sources } from "./sources";
import { readings } from "./text";

/** Enough to find someone; not enough to copy the register out. */
const MAX_MATCHES = 50;
/** As for a company search: past this the answer comes without GEMI. */
const GEMI_DEADLINE_MS = 25_000;
/**
 * Longer, since each company is its own request and GEMI takes 8 a minute;
 * clients give up on a tool after 60 seconds.
 */
const ROLES_DEADLINE_MS = 40_000;
const AT_ONCE = 4;
/** Failures after which GEMI is not asked about more companies. */
const MAX_FAILURES = 3;
/** Suggestions are extra: a first download this slow serves the next search. */
const SURNAMES_WAIT_MS = 5_000;

/** The files the nightly job publishes. */
export interface PeopleFiles {
  lookup: LoadLookup;
  surnames: LoadSurnames;
}

export async function findPerson(
  sources: Sources,
  files: PeopleFiles,
  name: string,
  today: string,
): Promise<PersonSearch> {
  // Sole traders first: two requests, before the quota goes on companies.
  const [soleTraders, roles] = await Promise.all([
    findSoleTraders(sources, name),
    findRoles(sources, files.lookup, name, today),
  ]);
  // A search that failed says nothing about the spelling.
  const nothing =
    roles.status === "ok" &&
    !roles.matches.length &&
    soleTraders.status === "ok" &&
    !soleTraders.matches.length;
  return {
    view: "person",
    query: name,
    roles,
    soleTraders,
    suggestions: nothing ? await suggestNames(files.surnames, name) : [],
  };
}

/** The name with the closest surnames in GEMI, when GEMI lacks this one. */
async function suggestNames(
  loadSurnames: LoadSurnames,
  name: string,
): Promise<string[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), SURNAMES_WAIT_MS);
  });
  const list = await Promise.race([loadSurnames().catch(() => null), late]);
  clearTimeout(timer);
  return list?.suggest(name) ?? [];
}

async function findRoles(
  sources: Sources,
  loadLookup: LoadLookup,
  name: string,
  today: string,
): Promise<PersonSearch["roles"]> {
  const { gemi } = sources;
  if (!gemi) return { status: "no-key" };
  if (!isFullName(name)) return { status: "short-name" };

  const wait = sources.gemiWait(ROLES_DEADLINE_MS);
  let isLate = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => {
    timer = setTimeout(() => {
      isLate = true;
      resolve("late");
    }, wait);
  });
  try {
    const loading = loadLookup();
    // A download that is late still serves the next call.
    loading.catch(() => {});
    const lookup = await Promise.race([loading, late]);
    if (lookup === "late") {
      return {
        status: "error",
        message: "The list of companies to check is still downloading",
      };
    }

    const candidates = lookup.candidates(name);
    const matches: PersonMatch[] = [];
    let next = 0;
    let checked = 0;
    let failures = 0;
    let failure: unknown;
    const checkOneByOne = async () => {
      while (
        next < candidates.length &&
        !isLate &&
        failures < MAX_FAILURES &&
        matches.length < MAX_MATCHES
      ) {
        try {
          const company = await gemi.getCompany(candidates[next++]!);
          if (company) matches.push(...rolesIn(company, name, today));
          checked++;
        } catch (error) {
          failures++;
          failure = error;
        }
      }
    };
    // Requests under way when time is up still end in the cache, so asking
    // again goes on from there.
    await Promise.race([
      Promise.all(Array.from({ length: AT_ONCE }, checkOneByOne)),
      late,
    ]);
    if (candidates.length) sources.gemiAnswered(checked > 0);
    if (candidates.length && !checked) {
      return {
        status: "error",
        message: failure
          ? describeError(failure)
          : `GEMI did not answer within ${wait / 1000} seconds`,
      };
    }
    return {
      status: "ok",
      asOf: lookup.header.completeAsOf ?? lookup.header.startedAt,
      possible: candidates.length,
      checked,
      full: matches.length >= MAX_MATCHES,
      matches: matches
        .slice(0, MAX_MATCHES)
        .sort(
          (a, b) =>
            Number(b.current) - Number(a.current) ||
            a.person.localeCompare(b.person, "el") ||
            a.company.name.localeCompare(b.company.name, "el"),
        ),
    };
  } catch (error) {
    return {
      status: "error",
      message: `The list of companies to check did not download (${describeError(error)})`,
    };
  } finally {
    clearTimeout(timer);
  }
}

/** The company's entries for the name, one for each spelling of it. */
function rolesIn(
  company: GemiCompany,
  name: string,
  today: string,
): PersonMatch[] {
  const matches = new Map<string, PersonMatch>();
  for (const entry of company.persons ?? []) {
    const person = entry.personName;
    if (!person || !namesPerson(person, name)) continue;
    const since = entry.dtFrom?.slice(0, 10) ?? null;
    const until = entry.dtTo?.slice(0, 10) ?? null;
    const current = !until || until >= today;
    const match = matches.get(person);
    if (!match || (current && !match.current)) {
      // Several roles in one company: the current ones speak for it.
      matches.set(person, {
        person,
        roles: entry.role ? [entry.role] : [],
        since,
        until,
        current,
        share: shareOf(entry) ?? match?.share ?? null,
        company: {
          name: company.coNameEl,
          afm: company.afm ?? null,
          legalType: company.legalType?.descr ?? null,
          status: company.status?.descr ?? null,
        },
      });
      continue;
    }
    match.share ??= shareOf(entry);
    if (current !== match.current) continue;
    if (entry.role && !match.roles.includes(entry.role)) {
      match.roles.push(entry.role);
    }
    if (since && (!match.since || since < match.since)) match.since = since;
    if (!until || (match.until && until > match.until)) match.until = until;
  }
  return [...matches.values()];
}

async function findSoleTraders(
  sources: Sources,
  name: string,
): Promise<PersonSearch["soleTraders"]> {
  const { gemi } = sources;
  if (!gemi) return { status: "no-key" };
  const wait = sources.gemiWait(GEMI_DEADLINE_MS);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => {
    timer = setTimeout(() => resolve("late"), wait);
  });
  try {
    const search = searchSoleTraders(gemi, name);
    // Left running when late, so its answer is cached for the next try.
    search.catch(() => {});
    const answer = await Promise.race([search, late]);
    sources.gemiAnswered(answer !== "late");
    return answer === "late"
      ? {
          status: "error",
          message: `GEMI did not answer within ${wait / 1000} seconds`,
        }
      : answer;
  } catch (error) {
    return { status: "error", message: describeError(error) };
  } finally {
    clearTimeout(timer);
  }
}

async function searchSoleTraders(
  gemi: GemiClient,
  name: string,
): Promise<PersonSearch["soleTraders"]> {
  const words = name.trim().split(/\s+/);
  // GEMI matches words in the order given, and most records, not all, put
  // the surname first.
  const orders = new Set([words.join(" "), [...words].reverse().join(" ")]);
  const pages = await Promise.all(
    [...orders].map((order) =>
      gemi.searchCompanies({ name: order, legalTypes: [GEMI_SOLE_TRADER] }),
    ),
  );
  const wanted = readings(name).map((reading) => reading.split(" "));
  const matches = new Map<number, CompanyMatch>();
  for (const company of pages.flatMap((page) => page.searchResults)) {
    if (company.isBranch || !company.afm) continue;
    // GEMI's search is loose; keep names holding every word.
    const held = readings(company.coNameEl).flatMap((reading) =>
      reading.split(" "),
    );
    const holds = wanted.some((all) =>
      all.every((word) => held.some((other) => other.startsWith(word))),
    );
    if (!holds) continue;
    matches.set(company.arGemi, {
      name: company.coNameEl,
      afm: company.afm,
      detail:
        [company.status?.descr, company.municipality?.descr]
          .filter(Boolean)
          .join(", ") || null,
    });
  }
  return {
    status: "ok",
    matches: [...matches.values()].slice(0, MAX_MATCHES),
    more:
      matches.size > MAX_MATCHES ||
      pages.some(
        (page) => page.searchMetadata.totalCount > page.searchResults.length,
      ),
  };
}

export function describePerson(search: PersonSearch): string {
  const { roles, soleTraders } = search;
  const lines = [
    `Companies in GEMI that name "${search.query}". GEMI gives nothing that tells namesakes apart, so entries may be different people: say "a person with this name", and call two entries one person only if the user says so or a document shows it.`,
    "",
    "Directors, managers and partners:",
  ];
  if (roles.status === "short-name") {
    lines.push(
      "Not searched: this needs the surname and the first name, both whole. Ask the person for them.",
    );
  } else if (roles.status === "no-key") {
    lines.push(
      `Not searched, because no GEMI API key is configured. ${GEMI_KEY_HELP}`,
    );
  } else if (roles.status === "error") {
    lines.push(
      `Not searched: ${roles.message}. Tell the person and suggest asking again in a minute.`,
    );
  } else {
    const left = roles.possible - roles.checked;
    if (left) {
      lines.push(
        roles.full
          ? `Only the first ${MAX_MATCHES} entries; ask for the father's name to narrow it down.`
          : `Checked only in part: ${roles.checked} of the ${roles.possible} companies that may name them, since GEMI answers 8 requests a minute. Others may be missing. Tell the person; asking again in a minute checks more, and the father's name narrows it down.`,
      );
    }
    lines.push(
      ...(roles.matches.length
        ? roles.matches.map(describeMatch)
        : [
            left
              ? "None found so far."
              : "None found. GEMI writes official first names, and may not list the father's name given.",
          ]),
      `The companies to check come from a reading of the register from ${roles.asOf.slice(0, 10)}; someone added to a company in the last days may be missing. Roles and dates are GEMI's own.`,
    );
  }
  lines.push("", "Sole traders, whose company name is their own:");
  if (soleTraders.status === "no-key") {
    lines.push(
      `Not searched, because no GEMI API key is configured. ${GEMI_KEY_HELP}`,
    );
  } else if (soleTraders.status === "error") {
    lines.push(
      `Not searched: ${soleTraders.message}. Tell the person and suggest asking again in a minute.`,
    );
  } else {
    lines.push(
      ...(soleTraders.matches.length
        ? soleTraders.matches.map(
            (match) =>
              `- ${match.name}, ΑΦΜ ${match.afm}${match.detail ? ` (${match.detail})` : ""}`,
          )
        : ["None found."]),
    );
    if (soleTraders.more) {
      lines.push("There are more; ask for a fuller name.");
    }
  }
  if (search.suggestions.length) {
    const partly = roles.status === "ok" && roles.checked < roles.possible;
    lines.push(
      "",
      `Closest names in GEMI: ${search.suggestions.join("; ")}. Call find_person with the first one now, without asking. Then say that nothing was found${partly ? " so far" : ""} for "${search.query}", that these results are for the closest name, and which other names were close.`,
    );
  } else if (
    roles.status === "ok" &&
    !roles.matches.length &&
    roles.checked === roles.possible &&
    soleTraders.status === "ok" &&
    !soleTraders.matches.length
  ) {
    lines.push(
      "",
      "GEMI has no surname closer than this one. If another spelling is likely, search it once and say so. Do not say the person has no companies: the name may be written another way.",
    );
  }
  return lines.join("\n");
}

function describeMatch(match: PersonMatch): string {
  const { company } = match;
  const about = [
    match.roles.join(", ") || null,
    match.share && `share ${match.share}`,
    match.since && `since ${match.since}`,
    match.current
      ? match.until && `term to ${match.until}`
      : `former, until ${match.until}`,
  ].filter(Boolean);
  const kind = [company.legalType, company.status].filter(Boolean).join(", ");
  return `- ${match.person}: ${about.join("; ")} at ${company.name}${company.afm ? `, ΑΦΜ ${company.afm}` : ""}${kind ? ` (${kind})` : ""}`;
}
