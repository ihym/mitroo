// A company's GEMI record, shaped for the widget's register, people,
// history and capital panels, and the lines the model reads about it.

import type { GemiCompany, GemiDocumentSet } from "@mitroo/sources/gemi";
import type {
  Branch,
  Filing,
  RegisterCompany,
  RegisterPerson,
  RegisterSection,
} from "../shared/overview";
import { describeError } from "./errors";
import type { Sources } from "./sources";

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
    const { searchResults } = await gemi.searchCompanies({ afm, size: 10 });
    const company =
      searchResults.find((result) => !result.isBranch) ?? searchResults[0];
    if (!company) return { status: "not-found" };
    // The history panel needs the filings; losing them only empties it.
    const documents = await gemi
      .getCompanyDocuments(company.arGemi)
      .catch(() => ({ decision: [], publication: [] }));
    return { status: "found", company: registerCompany(company, documents) };
  } catch (error) {
    return { status: "error", message: describeError(error) };
  }
}

export function registerCompany(
  company: GemiCompany,
  documents: GemiDocumentSet,
): RegisterCompany {
  const street = [company.street, company.streetNumber].filter(Boolean);
  const town = [company.zipCode, company.city].filter(Boolean);
  const address = [street.join(" "), town.join(" ")].filter(Boolean);
  const name = company.coNameEl;
  return {
    arGemi: company.arGemi,
    name,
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
    address: address.length ? address.join(", ") : null,
    municipality: company.municipality?.descr ?? null,
    prefecture: company.prefecture?.descr ?? null,
    website: company.url ?? null,
    email: company.email ?? null,
    objective: company.objective ?? null,
    activities: (company.activities ?? [])
      .filter((entry) => !entry.dtTo)
      .map((entry) => ({
        code: entry.activity.id,
        description: entry.activity.descr,
        type: entry.type ?? null,
      })),
    people: (company.persons ?? [])
      .flatMap((person): RegisterPerson[] => {
        const personName = person.personName ?? person.businessName;
        if (!personName) return [];
        return [
          {
            name: personName,
            role: person.role ?? null,
            since: person.dtFrom ?? null,
            until: person.dtTo ?? null,
            representation: person.isRepresentativeAlone
              ? "alone"
              : person.isRepresentativeInCommon
                ? "jointly"
                : null,
            share: person.percentage ?? null,
          },
        ];
      })
      .sort(
        (a, b) =>
          Number(a.until !== null) - Number(b.until !== null) ||
          (b.since ?? "").localeCompare(a.since ?? ""),
      ),
    capital: capitalFacts(company),
    branches: company.branch ?? [],
    filings: filings(documents),
  };
}

export function branchOf(record: GemiCompany): Branch {
  const street = [record.street, record.streetNumber].filter(Boolean).join(" ");
  const town = [record.zipCode, record.city].filter(Boolean).join(" ");
  return {
    arGemi: record.arGemi,
    name: record.coNameEl,
    address: [street, town].filter(Boolean).join(", ") || null,
    municipality: record.municipality?.descr ?? null,
    status: record.status?.descr ?? null,
  };
}

/**
 * GEMI's capital and stock records have no documented fields, so each is
 * shown as GEMI names it, with amounts in the record's currency.
 */
function capitalFacts(
  company: GemiCompany,
): { label: string; value: string }[] {
  const facts: { label: string; value: string }[] = [];
  const add = (
    records: Record<string, unknown>[] | null | undefined,
    prefix: string,
  ) => {
    for (const record of records ?? []) {
      const currency =
        typeof record.currency === "string" ? record.currency : null;
      for (const [key, value] of Object.entries(record)) {
        if (key === "currency" || value === null || typeof value === "object")
          continue;
        facts.push({
          label: `${prefix}${humanize(key)}`,
          value:
            typeof value === "number"
              ? currency && /capital|amount|value|price/i.test(key)
                ? money(value, currency)
                : value.toLocaleString("el-GR")
              : String(value),
        });
      }
    }
  };
  add(company.capital, "");
  add(company.stocks, "Shares: ");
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
      subject: "Founding documents (one-stop shop)",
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

export function describeRegister(register: RegisterSection): string[] {
  if (register.status === "no-key") {
    return ["GEMI: not checked, because no GEMI API key is configured."];
  }
  if (register.status === "not-found")
    return ["GEMI: no company with this tax ID."];
  if (register.status === "error") {
    return [`GEMI: lookup failed (${register.message}).`];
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
  const current = company.people.filter((person) => person.until === null);
  if (current.length) {
    lines.push(
      `Current people: ${current
        .slice(0, 10)
        .map((person) =>
          person.role ? `${person.name} (${person.role})` : person.name,
        )
        .join("; ")}.`,
    );
  }
  if (company.branches.length) {
    lines.push(`Branches: ${company.branches.length}.`);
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

function humanize(key: string): string {
  const words = key.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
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
