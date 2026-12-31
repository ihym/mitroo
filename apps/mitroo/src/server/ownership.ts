// Who owns a company: its current partners and shareholders in GEMI, and for
// each partner that is a company, that company's own, a few levels up. GEMI
// names a partner company without its tax ID, so each is found by name.
// People end a branch; find_person looks for other companies naming them.

import type { GemiCompany } from "@mitroo/sources/gemi";
import type {
  Holder,
  OwnedCompany,
  Owner,
  OwnershipGraph,
} from "../shared/ownership";
import type { CompanyMatch } from "../shared/search";
import { GEMI_KEY_HELP } from "../shared/gemi-key";
import { describeError } from "./errors";
import type { Gemi, Sources } from "./sources";
import { fold } from "./text";

/** Levels of partner companies one call looks up above the company asked about. */
export const MAX_LEVELS = 3;
/** GEMI requests one call may spend on partner companies: a minute of quota. */
export const MAX_LOOKUPS = 8;
/** As long as an overview waits for GEMI (`registerWithin`). */
const DEADLINE_MS = 40_000;
/** Enough to choose from when several companies share a partner's name. */
const MAX_CANDIDATES = 5;

type GemiPerson = NonNullable<GemiCompany["persons"]>[number];

/** Whether a role holds today: a board's end date is the end of its term. */
export function isCurrent(person: GemiPerson, today: string): boolean {
  return !person.dtTo || person.dtTo >= today;
}

/**
 * Whether GEMI lists someone as a partner or shareholder rather than only a
 * manager: the "Εταίροι" category, a partner's or shareholder's role, or a
 * share. An ΑΕ usually lists its board alone.
 */
export function isPartner(person: GemiPerson): boolean {
  if (shareOf(person)) return true;
  const said = fold(`${person.category ?? ""} ${person.role ?? ""}`);
  return /ΕΤΑΙΡΟ|ΜΕΤΟΧ|ΟΜΟΡΡΥΘΜ|ΕΤΕΡΟΡΡΥΘΜ/.test(said);
}

/** GEMI writes "-" or nothing for no share. */
export function shareOf(person: GemiPerson): string | null {
  const share = person.percentage?.trim();
  return share && share !== "-" ? share : null;
}

export async function loadOwnership(
  sources: Sources,
  afm: string,
  today = new Date().toISOString().slice(0, 10),
): Promise<OwnershipGraph["result"]> {
  const gemi = sources.gemi;
  if (!gemi) return { status: "no-key" };
  const wait = sources.gemiWait(DEADLINE_MS);
  const deadline = Date.now() + wait;

  let record: GemiCompany | undefined;
  try {
    const { searchResults } = await beforeDeadline(
      sources,
      gemi.searchCompanies({ afm }),
      deadline,
    );
    record =
      searchResults.find((result) => !result.isBranch) ?? searchResults[0];
  } catch (error) {
    return { status: "error", message: describeError(error) };
  }
  if (!record) return { status: "not-found" };

  const seen = new Map<number, string>();
  const budget = { left: MAX_LOOKUPS };
  const root = owned(record, today, seen);
  let level = root.pending;
  for (let depth = 1; depth <= MAX_LEVELS && level.length; depth++) {
    const next: Pending[] = [];
    // A level's lookups run together; the quota paces them.
    await Promise.all(
      level.map(async (partner) => {
        const found = await lookUp(sources, gemi, partner.name, budget, {
          deadline,
          wait,
        });
        if ("unresolved" in found) {
          partner.resolve({ kind: "company", unresolved: found.unresolved });
          return;
        }
        const known = seen.get(Number(found.record.arGemi));
        if (known !== undefined) {
          partner.resolve({
            kind: "company",
            repeat: { afm: known, arGemi: Number(found.record.arGemi) },
          });
          return;
        }
        const company = owned(found.record, today, seen);
        partner.resolve({ kind: "company", found: company.company });
        next.push(...company.pending);
      }),
    );
    level = next;
  }
  for (const partner of level) {
    partner.resolve({ kind: "company", unresolved: { reason: "limit" } });
  }
  return { status: "found", root: root.company };
}

/** A partner company whose record is still to be looked up. */
interface Pending {
  name: string;
  resolve(holder: Holder): void;
}

/** A company and its current owners, the companies among them pending. */
function owned(
  record: GemiCompany,
  today: string,
  seen: Map<number, string>,
): { company: OwnedCompany; pending: Pending[] } {
  seen.set(Number(record.arGemi), record.afm ?? "");
  const byName = new Map<string, Owner>();
  const pending: Pending[] = [];
  for (const person of record.persons ?? []) {
    if (!isCurrent(person, today)) continue;
    // A company is followed whatever its role; a person only as a partner.
    const isCompany = !person.personName && Boolean(person.businessName);
    if (!isCompany && !isPartner(person)) continue;
    const name = (person.personName ?? person.businessName ?? "").trim();
    if (!name) continue;
    // One record lists a partner who also manages twice, under one name:
    // within a company that is one holder, never across companies.
    const key = `${isCompany}:${fold(name)}`;
    const existing = byName.get(key);
    if (existing) {
      if (person.role && !existing.roles.includes(person.role)) {
        existing.roles.push(person.role);
      }
      existing.share ??= shareOf(person);
      if (person.dtFrom && (!existing.since || person.dtFrom < existing.since))
        existing.since = person.dtFrom;
      continue;
    }
    const owner: Owner = {
      name,
      roles: person.role ? [person.role] : [],
      share: shareOf(person),
      since: person.dtFrom ?? null,
      holder: isCompany
        ? { kind: "company", unresolved: { reason: "limit" } }
        : { kind: "person" },
    };
    byName.set(key, owner);
    if (isCompany) {
      pending.push({ name, resolve: (holder) => (owner.holder = holder) });
    }
  }
  return {
    company: {
      name: record.coNameEl,
      afm: record.afm ?? "",
      arGemi: Number(record.arGemi),
      legalType: record.legalType?.descr ?? null,
      status: record.status?.descr ?? null,
      owners: [...byName.values()].sort(
        (a, b) =>
          Number(b.holder.kind === "company") -
            Number(a.holder.kind === "company") ||
          shareValue(b.share) - shareValue(a.share),
      ),
    },
    pending,
  };
}

type Found =
  | { record: GemiCompany }
  | { unresolved: Extract<Holder, { unresolved: unknown }>["unresolved"] };

/**
 * The one GEMI company a partner's name stands for. GEMI's name search is
 * fuzzy, so only the same name counts, legal form aside ("Ε Π Ε" in the
 * partner list is "Ε.Π.Ε" in the register). Without a match, the name is
 * searched again without its legal form, which GEMI may spell out.
 */
async function lookUp(
  sources: Sources,
  gemi: Gemi,
  name: string,
  budget: { left: number },
  time: { deadline: number; wait: number },
): Promise<Found> {
  const core = withoutLegalForm(name);
  const queries = [name, ...(core && core !== name ? [core] : [])];
  for (const query of queries) {
    if (budget.left <= 0) return { unresolved: { reason: "limit" } };
    budget.left--;
    let results: GemiCompany[];
    try {
      ({ searchResults: results } = await beforeDeadline(
        sources,
        gemi.searchCompanies({ name: query }),
        time.deadline,
        time.wait,
      ));
    } catch (error) {
      return {
        unresolved: { reason: "failed", message: describeError(error) },
      };
    }
    const same = results.filter(
      (result) => !result.isBranch && sameName(name, result),
    );
    // "Χ ΕΠΕ" and "Χ ΑΕ" share a core; the full name tells them apart.
    const exact = same.filter((result) =>
      namesOf(result).some((other) => key(other) === key(name)),
    );
    const [only] = exact.length === 1 ? exact : same;
    if (only && (exact.length === 1 || same.length === 1)) {
      return { record: only };
    }
    if (same.length > 1) {
      return {
        unresolved: {
          reason: "several",
          candidates: same.slice(0, MAX_CANDIDATES).map(candidate),
        },
      };
    }
  }
  return { unresolved: { reason: "not-in-gemi" } };
}

function candidate(record: GemiCompany): CompanyMatch {
  return {
    name: record.coNameEl,
    afm: record.afm ?? "",
    detail:
      [record.status?.descr, record.municipality?.descr]
        .filter(Boolean)
        .join(", ") || null,
  };
}

function namesOf(record: GemiCompany): string[] {
  return [
    record.coNameEl,
    ...(record.coTitlesEl ?? []),
    ...(record.coNamesEn ?? []),
    ...(record.coTitlesEn ?? []),
  ].filter(Boolean);
}

/** Whether a record carries a partner's name, legal form aside. */
export function sameName(name: string, record: GemiCompany): boolean {
  const wanted = companyKey(name);
  return namesOf(record).some((other) => companyKey(other) === wanted);
}

/** A company's name to compare by, legal form aside. */
export function companyKey(name: string): string {
  return key(withoutLegalForm(name) || name);
}

/** Letters and digits alone, accents dropped and look-alikes read as Greek. */
function key(name: string): string {
  return fold(name).replace(/[^\p{L}\p{N}]/gu, "");
}

const LEGAL_PHRASES = [
  "ΙΔΙΩΤΙΚΗ ΚΕΦΑΛΑΙΟΥΧΙΚΗ ΕΤΑΙΡΕΙΑ",
  "ΕΤΑΙΡΕΙΑ ΠΕΡΙΟΡΙΣΜΕΝΗΣ ΕΥΘΥΝΗΣ",
  "ΑΝΩΝΥΜΗ ΕΤΑΙΡΕΙΑ",
  "ΑΝΩΝΥΜΟΣ ΕΤΑΙΡΕΙΑ",
  "ΟΜΟΡΡΥΘΜΗ ΕΤΑΙΡΕΙΑ",
  "ΕΤΕΡΟΡΡΥΘΜΗ ΕΤΑΙΡΕΙΑ",
  "ΜΟΝΟΠΡΟΣΩΠΗ",
  "ΜΟΝΟΠΡΟΣΩΠΟΣ",
  "LIMITED LIABILITY COMPANY",
  "PRIVATE COMPANY",
  "SOCIETE ANONYME",
  "SINGLE MEMBER",
  "LIMITED",
];
/** Written with or without dots or spaces between the letters. */
const LEGAL_ABBREVIATIONS = [
  "ΑΕΒΕ",
  "ΑΒΕΕ",
  "ΑΤΕΕ",
  "ΑΤΕ",
  "ΕΠΕ",
  "ΙΚΕ",
  "ΑΕ",
  "ΟΕ",
  "ΕΕ",
  "ΜΟΝ",
  "LTD",
  "SA",
];

/** Greek capitals and the Latin letters registers type in their place. */
const LOOK_ALIKE: Record<string, string> = {
  Α: "A",
  Β: "B",
  Ε: "E",
  Η: "H",
  Ι: "I",
  Κ: "K",
  Μ: "M",
  Ν: "N",
  Ο: "O",
  Ρ: "P",
  Τ: "T",
  Χ: "X",
  Υ: "Y",
  Ζ: "Z",
};
const LATIN_LOOK_ALIKE = Object.fromEntries(
  Object.entries(LOOK_ALIKE).map(([greek, latin]) => [latin, greek]),
);

function letter(char: string): string {
  const other = LOOK_ALIKE[char] ?? LATIN_LOOK_ALIKE[char];
  return other ? `[${char}${other}]` : char;
}

// Word edges are letters, not \b, which knows only Latin.
const LEGAL_FORM = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${[
    ...LEGAL_PHRASES.map((phrase) =>
      phrase
        .split(" ")
        .map((word) => [...word].map(letter).join(""))
        .join("[\\s.]+"),
    ),
    ...LEGAL_ABBREVIATIONS.map((abbreviation) =>
      [...abbreviation].map(letter).join("[\\s.]*"),
    ),
  ].join("|")})\\.?(?![\\p{L}\\p{N}])`,
  "gu",
);

/** A company's name without its legal form, in its own letters, or "" if nothing is left. */
export function withoutLegalForm(name: string): string {
  const plain = name.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();
  return plain
    .replace(LEGAL_FORM, " ")
    .replace(/[\s.,\-–]+$/u, "")
    .replace(/\s+/g, " ")
    .trim();
}

function shareValue(share: string | null): number {
  const value = Number.parseFloat((share ?? "").replace(",", "."));
  return Number.isFinite(value) ? value : -1;
}

/**
 * A GEMI request within the call's deadline. Past it the request goes on,
 * so its answer reaches the cache for the next call.
 */
async function beforeDeadline<T>(
  sources: Sources,
  request: Promise<T>,
  deadline: number,
  wait = deadline - Date.now(),
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => {
    timer = setTimeout(
      () => resolve("late"),
      Math.max(0, deadline - Date.now()),
    );
  });
  try {
    const answer = await Promise.race([request, late]);
    if (answer === "late") {
      request.catch(() => {});
      sources.gemiAnswered(false);
      throw new Error(
        `GEMI did not answer within ${Math.round(wait / 1000)} seconds`,
      );
    }
    sources.gemiAnswered(true);
    return answer;
  } finally {
    clearTimeout(timer);
  }
}

export function describeOwnership(graph: OwnershipGraph): string {
  const { result } = graph;
  if (result.status === "no-key") {
    return `Ownership needs GEMI, and no GEMI API key is configured. ${GEMI_KEY_HELP}`;
  }
  if (result.status === "not-found") {
    return `GEMI has no company with ΑΦΜ ${graph.afm}.`;
  }
  if (result.status === "error") {
    return `GEMI did not answer (${result.message}). Tell the person and suggest asking again in a minute.`;
  }
  const { root } = result;
  const title = `${root.name} (ΑΦΜ ${root.afm}, GEMI ${root.arGemi})`;
  if (!root.owners.length) {
    return `GEMI lists no current partners or shareholders for ${title}.${
      /ΑΕ/.test(root.legalType ?? "")
        ? " For a public limited company (ΑΕ) it usually lists only the board, which company_overview shows."
        : ""
    }`;
  }
  return [
    `Current owners of ${title}, as GEMI lists its partners and shareholders. GEMI gives no tax ID for a partner, so partner companies were matched by their name. People end each branch; find_person looks for other companies naming them. A name in two places is not taken for one person.`,
    ...lines(root, 0),
  ].join("\n");
}

function lines(company: OwnedCompany, depth: number): string[] {
  const indent = "  ".repeat(depth);
  return company.owners.flatMap((owner) => {
    const about = [
      owner.roles.join(", ") || null,
      owner.share,
      owner.since && `since ${owner.since}`,
    ]
      .filter(Boolean)
      .join(", ");
    const head = `${indent}- ${owner.name}: ${owner.holder.kind}${about ? `, ${about}` : ""}`;
    const { holder } = owner;
    if (holder.kind === "person") return [head];
    if ("found" in holder) {
      const found = holder.found;
      return [
        `${head}; in GEMI as ${found.name} (${[
          `ΑΦΜ ${found.afm}`,
          found.legalType,
          found.status,
        ]
          .filter(Boolean)
          .join(
            ", ",
          )}).${found.owners.length ? " Its owners:" : " GEMI lists no partners for it."}`,
        ...lines(found, depth + 1),
      ];
    }
    if ("repeat" in holder) {
      return [`${head}; ΑΦΜ ${holder.repeat.afm}, already listed above.`];
    }
    const { unresolved } = holder;
    switch (unresolved.reason) {
      case "not-in-gemi":
        return [
          `${head}; no company by this name in GEMI, as for one registered abroad.`,
        ];
      case "several":
        return [
          `${head}; ${unresolved.candidates.length} companies in GEMI share this name, so it was not followed: ${unresolved.candidates
            .map((match) => `${match.name} (ΑΦΜ ${match.afm})`)
            .join("; ")}.`,
        ];
      case "limit":
        return [
          `${head}; not looked up, as one call follows ${MAX_LEVELS} levels and ${MAX_LOOKUPS} partner companies at most. Call company_ownership on ΑΦΜ ${company.afm} to go further.`,
        ];
      case "failed":
        return [
          `${head}; its lookup failed (${unresolved.message}). Ask again in a minute.`,
        ];
    }
  });
}
