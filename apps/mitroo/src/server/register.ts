// A company's GEMI record, shaped for the widget's register, people,
// history and capital panels, and the lines the model reads about it.

import {
  GEMI_STATEMENT_SUBJECTS,
  type GemiCompany,
  type GemiDocumentSet,
} from "@mitroo/sources/gemi";
import type {
  Branch,
  Filing,
  RegisterCompany,
  RegisterPerson,
  RegisterSection,
  StatementsFiling,
} from "../shared/overview";
import { GEMI_KEY_HELP } from "../shared/gemi-key";
import { describeError } from "./errors";
import { isCurrent, isPartner, shareOf } from "./ownership";
import type { Sources } from "./sources";
import { companyOf, isCompany, MAX_SHARED, namesAgree } from "./tax-id";

const MAX_FILINGS = 50;
/** Branches the widget may load at once. */
export const MAX_BRANCHES = 20;

export async function loadRegister(
  sources: Sources,
  afm: string,
): Promise<RegisterSection> {
  const gemi = sources.gemi;
  if (!gemi) return { status: "no-key" };
  try {
    // A full page: the search also brings some of the company's branches
    // as records of their own (4 of OTE's 18), saving a request each.
    const { searchResults } = await gemi.searchCompanies({ afm });
    const company = companyOf(searchResults);
    if (!company) return { status: "not-found" };
    // Losing the filings costs only the history panel, which says so.
    let filingsError: string | null = null;
    const documents = await gemi
      .getCompanyDocuments(company.arGemi)
      .catch((error: unknown) => {
        filingsError = describeError(error);
        return { decision: [], publication: [] };
      });
    const branches = new Set(company.branch ?? []);
    return {
      status: "found",
      company: {
        ...registerCompany(company, documents),
        filingsError,
        sameAfm: searchResults
          .filter(
            (other) =>
              isCompany(other) && !namesAgree(other.coNameEl, company.coNameEl),
          )
          .map(({ coNameEl, status }) => ({
            name: coNameEl,
            status: status?.descr ?? null,
          })),
        branchDetails: searchResults
          .filter((result) => result.isBranch && branches.has(result.arGemi))
          .map(branchOf),
      },
    };
  } catch (error) {
    return { status: "error", message: describeError(error) };
  }
}

export function registerCompany(
  company: GemiCompany,
  documents: GemiDocumentSet,
  today = new Date().toISOString().slice(0, 10),
): RegisterCompany {
  const name = company.coNameEl;
  return {
    arGemi: company.arGemi,
    name,
    sameAfm: [],
    otherNames: [
      ...new Set([
        ...(company.coNamesEn ?? []),
        ...(company.coTitlesEl ?? []),
        ...(company.coTitlesEn ?? []),
      ]),
    ].filter((other) => other && other !== name),
    legalType: company.legalType?.descr ?? null,
    status: company.status?.descr ?? null,
    statusSince: company.lastStatusChange ?? null,
    incorporationDate: company.incorporationDate ?? null,
    gemiOffice: company.gemiOffice?.descr ?? null,
    address: addressOf(company),
    municipality: company.municipality?.descr ?? null,
    prefecture: company.prefecture?.descr ?? null,
    website: company.url ?? null,
    email: company.email ?? null,
    objective: company.objective ?? null,
    activities: (company.activities ?? [])
      .filter((entry) => !entry.dtTo)
      .map((entry) => ({
        code: entry.activity.id,
        description: entry.activity.descr ?? "",
        type: entry.type ?? null,
      })),
    people: (company.persons ?? [])
      .flatMap((person): RegisterPerson[] => {
        const personName = person.personName ?? person.businessName;
        if (!personName) return [];
        return [
          {
            name: personName,
            kind: person.personName ? "person" : "company",
            partner: isPartner(person),
            role: person.role ?? null,
            since: person.dtFrom ?? null,
            until: person.dtTo ?? null,
            current: isCurrent(person, today),
            representation: person.isRepresentativeAlone
              ? "alone"
              : person.isRepresentativeInCommon
                ? "jointly"
                : null,
            share: shareOf(person),
          },
        ];
      })
      .sort(
        (a, b) =>
          Number(b.current) - Number(a.current) ||
          (b.since ?? "").localeCompare(a.since ?? ""),
      ),
    capital: capitalFacts(company),
    branches: company.branch ?? [],
    branchDetails: [],
    filings: filings(documents),
    statements: statements(documents),
    filingsError: null,
  };
}

export function branchOf(record: GemiCompany): Branch {
  return {
    arGemi: record.arGemi,
    name: record.coNameEl,
    address: addressOf(record),
    municipality: record.municipality?.descr ?? null,
    status: record.status?.descr ?? null,
  };
}

function addressOf(record: GemiCompany): string | null {
  // GEMI writes "0" for a missing street number.
  const number = record.streetNumber === "0" ? null : record.streetNumber;
  const street = [record.street, number].filter(Boolean).join(" ");
  const town = [record.zipCode, record.city].filter(Boolean).join(" ");
  return [street, town].filter(Boolean).join(", ") || null;
}

/** Share capital and shares, from GEMI's capital and stock records. */
function capitalFacts(
  company: GemiCompany,
): { label: string; value: string }[] {
  const facts: { label: string; value: string }[] = [];
  // GEMI writes "Euro"; shares carry no currency of their own.
  let currency = "EUR";
  for (const record of company.capital ?? []) {
    if (record.currency && record.currency !== "Euro") {
      currency = record.currency;
    }
    const add = (label: string, amount: number | null | undefined) => {
      if (amount) facts.push({ label, value: money(amount, currency) });
    };
    add("Κεφάλαιο", record.capitalStock);
    add("Εξωκεφαλαιακές εισφορές", record.ecsokefalaiikes);
    add("Εγγυητικές εισφορές", record.eggiitikes);
  }
  for (const stock of company.stocks ?? []) {
    if (!stock.amount) continue;
    const each = stock.nominalPrice
      ? ` των ${money(stock.nominalPrice, currency)}`
      : "";
    facts.push({
      label: stock.stockType ? `Μετοχές (${stock.stockType})` : "Μετοχές",
      value: `${stock.amount.toLocaleString("el-GR")}${each}`,
    });
  }
  return facts;
}

function filings(documents: GemiDocumentSet): Filing[] {
  const decisions = (documents.decision ?? []).map((decision): Filing => ({
    date:
      decision.dateRegistrated ??
      decision.dateAnnounced ??
      decision.dateAssemblyDecided ??
      null,
    subject: decision.decisionSubject ?? null,
    summary: decision.summary ?? null,
    decidedBy: decision.assembly ?? null,
    kak: decision.kak ?? null,
    status: decision.applicationStatusDescription ?? null,
    url: decision.assemblyDecisionUrl ?? null,
  }));
  const publications = (documents.publication ?? []).map(
    (publication): Filing => ({
      date: null,
      subject: "Έγγραφα σύστασης (Υπηρεσία μίας στάσης)",
      summary: null,
      decidedBy: null,
      kak: publication.kad ?? null,
      status: null,
      url: publication.url ?? null,
    }),
  );
  return [
    ...decisions.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "")),
    ...publications,
  ].slice(0, MAX_FILINGS);
}

function statements(documents: GemiDocumentSet): StatementsFiling[] {
  return (
    (documents.decision ?? [])
      .flatMap((decision): StatementsFiling[] => {
        if (!decision.kak) return [];
        if (!GEMI_STATEMENT_SUBJECTS.has(decision.decisionSubjectID ?? "")) {
          return [];
        }
        const meeting = Number(decision.dateAssemblyDecided?.slice(0, 4));
        return [
          {
            year: meeting ? meeting - 1 : null,
            date: decision.dateRegistrated ?? decision.dateAnnounced ?? null,
            kak: decision.kak,
            url: decision.assemblyDecisionUrl ?? null,
          },
        ];
      })
      // Several years can be filed the same day; the latest year first.
      .sort(
        (a, b) =>
          (b.date ?? "").localeCompare(a.date ?? "") ||
          (b.year ?? 0) - (a.year ?? 0),
      )
  );
}

export function describeRegister(register: RegisterSection): string[] {
  if (register.status === "no-key") {
    return [
      `GEMI: not checked, because no GEMI API key is configured. ${GEMI_KEY_HELP}`,
    ];
  }
  if (register.status === "not-found")
    return ["GEMI: no company with this tax ID."];
  if (register.status === "error") {
    return [
      `GEMI: lookup failed (${register.message}); the register, its people and the financial statements filed show once GEMI answers.`,
    ];
  }

  const { company } = register;
  const lines = [
    `GEMI: number ${company.arGemi}, ${[
      company.legalType,
      company.status &&
        `${company.status}${company.statusSince ? ` since ${company.statusSince}` : ""}`,
    ]
      .filter(Boolean)
      .join(", ")}${
      company.incorporationDate
        ? `, incorporated ${company.incorporationDate}`
        : ""
    }.`,
  ];
  if (company.otherNames.length) {
    lines.push(`Also known as: ${company.otherNames.join("; ")}.`);
  }
  if (company.address) lines.push(`Address: ${company.address}.`);
  const main = company.activities.find((activity) =>
    /κύρια|main/i.test(activity.type ?? ""),
  );
  if (main ?? company.activities[0]) {
    const activity = main ?? company.activities[0]!;
    lines.push(`Main activity: ${activity.code} ${activity.description}.`);
  }
  if (company.capital.length) {
    lines.push(
      `Capital: ${company.capital.map((fact) => `${fact.label} ${fact.value}`).join("; ")}.`,
    );
  }
  const current = company.people.filter((person) => person.current);
  if (current.length) {
    lines.push(
      `Current people: ${current
        .slice(0, 10)
        .map((person) => {
          const about = [
            person.kind === "company" ? "a company" : null,
            person.role,
            person.share,
          ].filter(Boolean);
          return about.length
            ? `${person.name} (${about.join(", ")})`
            : person.name;
        })
        .join("; ")}.`,
    );
  }
  if (current.some((person) => person.kind === "company")) {
    lines.push(
      "Some partners are companies: company_ownership follows them to who owns them.",
    );
  }
  if (company.sameAfm.length) {
    lines.push(
      `GEMI also has this tax ID on ${company.sameAfm
        .slice(0, MAX_SHARED)
        .map(({ name, status }) => `${name}${status ? ` (${status})` : ""}`)
        .join(
          "; ",
        )}${company.sameAfm.length > MAX_SHARED ? "; and more" : ""}. Contracts and payments are filed by tax ID, so some may be theirs.`,
    );
  }
  if (company.branches.length) {
    lines.push(`Branches: ${company.branches.length}.`);
  }
  if (company.filingsError) {
    lines.push(
      `GEMI did not give the company's filings (${company.filingsError}), so its financial statements are unknown, not missing. Tell the person and suggest asking again in a minute.`,
    );
  }
  if (company.statements.length) {
    lines.push(
      `Financial statements filed: ${company.statements
        .slice(0, 5)
        .map(
          (filing) =>
            `${filing.year ? `${filing.year}, ` : ""}ΚΑΚ ${filing.kak}`,
        )
        .join(
          "; ",
        )}. Read one with read_document, arGemi ${company.arGemi} and its ΚΑΚ; the year is inferred from the approving meeting, and the file's first page states it.`,
    );
  }
  const recent = company.filings.filter((filing) => filing.date).slice(0, 3);
  if (recent.length) {
    lines.push(
      `Latest GEMI filings: ${recent
        .map((filing) => `${filing.date} ${filing.subject ?? "filing"}`)
        .join("; ")}.`,
    );
  }
  return lines;
}

function money(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("el-GR", {
      style: "currency",
      currency,
    }).format(amount);
  } catch {
    return `${amount.toLocaleString("el-GR")} ${currency}`;
  }
}
