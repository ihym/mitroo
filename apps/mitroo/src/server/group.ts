// The companies around one: those that name the same people, or list the same
// partner companies. GEMI records no groups, but the companies of one usually
// have the same partners and managers, and the people lookup says which
// companies may name a person. GEMI's own records then show what is shared.

import type { GemiCompany } from "@mitroo/sources/gemi";
import { GEMI_KEY_HELP } from "../shared/gemi-key";
import type {
  CompanyGroup,
  GroupCompany,
  GroupFound,
  RelatedCompany,
  SharedHolder,
} from "../shared/group";
import { checkCompanies, deadlineIn } from "./company-checks";
import { describeError } from "./errors";
import {
  companyKey,
  isCurrent,
  isPartner,
  sameName,
  shareOf,
} from "./ownership";
import { isFullName, sameWrittenName } from "./people-lookup";
import type { LoadLookup } from "./people-lookup-file";
import type { Sources } from "./sources";

/**
 * People whose other companies are looked for, partners first. A longer list
 * is a board, whose members sit on boards of unrelated companies too.
 */
const MAX_PEOPLE = 8;
/**
 * Companies one call checks, those naming most of the people first. Past
 * these are companies with one common name in them.
 */
export const MAX_CHECKED = 60;
/** As for a person: GEMI takes 8 a minute, and clients give up after 60 s. */
const DEADLINE_MS = 40_000;

export async function loadGroup(
  sources: Sources,
  loadLookup: LoadLookup,
  afm: string,
  today: string,
): Promise<CompanyGroup["result"]> {
  const { gemi } = sources;
  if (!gemi) return { status: "no-key" };
  const wait = sources.gemiWait(DEADLINE_MS);
  const deadline = deadlineIn(wait);
  const tooLate = `GEMI did not answer within ${wait / 1000} seconds`;
  try {
    const loading = loadLookup();
    // A download that is late still serves the next call.
    loading.catch(() => {});
    const searching = gemi.searchCompanies({ afm });
    searching.catch(() => {});
    const search = await Promise.race([searching, deadline.late]);
    sources.gemiAnswered(search !== "late");
    if (search === "late") return { status: "error", message: tooLate };
    const { searchResults } = search;
    const record =
      searchResults.find((result) => !result.isBranch) ?? searchResults[0];
    if (!record) return { status: "not-found" };

    const holders = holdersOf(record, today);
    const everyone = holders.filter(
      ({ kind, name }) => kind === "person" && isFullName(name),
    );
    const people = everyone.slice(0, MAX_PEOPLE).map(({ name }) => name);
    const company = aboutCompany(record);
    if (!people.length) return { status: "no-people", company };

    const lookup = await Promise.race([
      loading.catch((error: unknown) => {
        throw new Error(
          `The list of companies to check did not download (${describeError(error)})`,
        );
      }),
      deadline.late,
    ]);
    if (lookup === "late") {
      return {
        status: "error",
        message: "The list of companies to check is still downloading",
      };
    }
    const candidates = byMostNames(
      await Promise.all(people.map(async (name) => lookup.candidates(name))),
    ).filter((number) => number !== Number(record.arGemi));

    const related: RelatedCompany[] = [];
    const { checked, failure } = await checkCompanies(
      gemi,
      candidates.slice(0, MAX_CHECKED),
      deadline,
      (other) => {
        const match = relate(record, holders, other, today);
        if (match) related.push(match);
      },
    );
    if (candidates.length && !checked) {
      sources.gemiAnswered(false);
      return {
        status: "error",
        message: failure ? describeError(failure) : tooLate,
      };
    }
    return {
      status: "found",
      company,
      people,
      peopleLeft: everyone.length - people.length,
      peopleAsOf: lookup.header.completeAsOf ?? lookup.header.startedAt,
      possible: candidates.length,
      checked,
      full: checked >= MAX_CHECKED,
      related: related.sort(
        (a, b) =>
          Number(b.close) - Number(a.close) ||
          b.shared.length - a.shared.length ||
          a.name.localeCompare(b.name, "el"),
      ),
    };
  } catch (error) {
    return { status: "error", message: describeError(error) };
  } finally {
    deadline.clear();
  }
}

/** Companies on several of the lists first, then those on the shortest one. */
function byMostNames(lists: number[][]): number[] {
  const found = new Map<number, { names: number; shortest: number }>();
  for (const list of lists) {
    for (const number of list) {
      const known = found.get(number);
      found.set(number, {
        names: (known?.names ?? 0) + 1,
        shortest: Math.min(known?.shortest ?? list.length, list.length),
      });
    }
  }
  return [...found]
    .sort(
      ([a, one], [b, other]) =>
        other.names - one.names || one.shortest - other.shortest || b - a,
    )
    .map(([number]) => number);
}

/** Who a company lists today, once each, partners first. */
function holdersOf(record: GemiCompany, today: string): SharedHolder[] {
  const holders = new Map<string, SharedHolder & { partner: boolean }>();
  for (const person of record.persons ?? []) {
    const name = person.personName ?? person.businessName;
    if (!name || !isCurrent(person, today)) continue;
    const known = holders.get(name);
    holders.set(name, {
      name,
      kind: person.personName ? "person" : "company",
      share: known?.share ?? shareOf(person),
      partner: known?.partner || isPartner(person),
    });
  }
  return [...holders.values()]
    .sort((a, b) => Number(b.partner) - Number(a.partner))
    .map(({ name, kind, share }) => ({ name, kind, share }));
}

/** What `other` has in common with the company, or null for nothing. */
function relate(
  record: GemiCompany,
  holders: SharedHolder[],
  other: GemiCompany,
  today: string,
): RelatedCompany | null {
  const theirs = holdersOf(other, today);
  const shared = holders.flatMap(({ name, kind }): SharedHolder[] => {
    const same = theirs.find(
      (holder) =>
        holder.kind === kind &&
        (kind === "person"
          ? sameWrittenName(holder.name, name)
          : companyKey(holder.name) === companyKey(name)),
    );
    return same ? [{ name, kind, share: same.share }] : [];
  });
  const lists = (all: SharedHolder[], company: GemiCompany) =>
    all.some(({ kind, name }) => kind === "company" && sameName(name, company));
  const ownership = lists(theirs, record)
    ? "owned-by-it"
    : lists(holders, other)
      ? "owns-it"
      : null;
  if (!shared.length && !ownership) return null;
  return {
    ...aboutCompany(other),
    shared,
    ownership,
    close: shared.length > 1 || ownership !== null,
  };
}

function aboutCompany(record: GemiCompany): GroupCompany {
  const activities = (record.activities ?? []).filter((entry) => !entry.dtTo);
  const main =
    activities.find((entry) => /κύρια/i.test(entry.type ?? "")) ??
    activities[0];
  const title = record.coTitlesEl?.find((name) => name.trim())?.trim() ?? null;
  return {
    name: record.coNameEl,
    title:
      title && companyKey(title) !== companyKey(record.coNameEl) ? title : null,
    afm: record.afm ?? null,
    legalType: record.legalType?.descr ?? null,
    status: record.status?.descr ?? null,
    municipality: record.municipality?.descr ?? null,
    activity: main?.activity.descr ?? null,
  };
}

export function describeGroup({ afm, result }: CompanyGroup): string {
  switch (result.status) {
    case "no-key":
      return `Related companies need GEMI, and no GEMI API key is configured. ${GEMI_KEY_HELP}`;
    case "not-found":
      return `GEMI has no company with ΑΦΜ ${afm}.`;
    case "error":
      return `The search did not finish: ${result.message}. Tell the person and suggest asking again in a minute.`;
    case "no-people":
      return `GEMI lists no current people in ${result.company.name} (ΑΦΜ ${afm}), so there is nobody to look for in other companies. For a sole trader, call find_person with the name; if its partners are companies, company_ownership follows them.`;
    case "found":
      return describeFound(result, afm);
  }
}

function describeFound(result: GroupFound, afm: string): string {
  const { company, people, peopleLeft, possible, checked, related } = result;
  const close = related.filter((other) => other.close);
  const single = related.filter((other) => !other.close);
  const lines = [
    `Companies in GEMI with the same people or partner companies as ${company.name} (ΑΦΜ ${afm}). GEMI does not record groups: say these share partners or managers, and that calling them one group is a conclusion from that.`,
    `Looked for its current people: ${people.join("; ")}.${
      peopleLeft
        ? ` ${peopleLeft} more were left out, as this looks for ${people.length} at most.`
        : ""
    }`,
  ];
  if (checked < possible) {
    lines.push(
      `Checked only in part: ${checked} of the ${possible} companies that may name them, those likely to share most first. ${
        result.full
          ? "One call checks no more than that."
          : "GEMI answers 8 requests a minute; asking again in a minute checks more."
      } Do not give the count as complete.`,
    );
  }
  lines.push(
    "",
    `More than one name in common, or one owns part of the other (${close.length}, besides the company itself):`,
    ...(close.length ? close.map(describeRelated) : ["None found."]),
  );
  if (single.length) {
    lines.push(
      "",
      `One name in common (${single.length}). It may be a namesake or an outside manager, so do not count these as the same group:`,
      ...single.map(describeRelated),
    );
  }
  lines.push(
    "",
    `Not found this way: sole traders, and companies linked only through a partner company, without the same people. To go further, call this again with the ΑΦΜ of a company above whose other partners matter. The companies to check come from a reading of the register from ${result.peopleAsOf.slice(0, 10)}, so the last days' changes may be missing.`,
  );
  return lines.join("\n");
}

function describeRelated(other: RelatedCompany): string {
  const about = [
    other.afm && `ΑΦΜ ${other.afm}`,
    other.title && `title ${other.title}`,
    other.legalType,
    other.status,
    other.municipality,
    other.activity,
  ].filter(Boolean);
  const links = [
    ...other.shared.map(
      ({ name, share }) => `${name}${share ? ` (${share} here)` : ""}`,
    ),
    other.ownership === "owned-by-it" && "lists the company as its partner",
    other.ownership === "owns-it" && "is a partner in the company",
  ].filter(Boolean);
  return `- ${other.name} (${about.join(", ")}): ${links.join("; ")}`;
}
