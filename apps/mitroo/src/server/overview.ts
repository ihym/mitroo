// Builds a company overview from the three registers, then the text summary
// the model reads in place of the widget's data.

import { diavgeiaPayer, diavgeiaReceiverShare } from "@mitroo/sources/diavgeia";
import type { GemiCompany } from "@mitroo/sources/gemi";
import { SourceHttpError } from "@mitroo/sources/http";
import {
  PAYMENT_TYPE_ID,
  type CompanyOverview,
  type ContractsData,
  type OverviewPeriod,
  type PaymentItem,
  type PaymentsData,
  type RegisterCompany,
  type RegisterSection,
  type Section,
} from "../shared/overview";
import type { Sources } from "./sources";

/**
 * Pages read per calendar quarter and register: up to 200 contracts and 400
 * decisions a quarter.
 */
const MAX_PAGES_PER_QUARTER = 4;
/** Quarters read at the same time from one register. */
const PARALLEL_QUARTERS = 3;

/** Diavgeia and KIMDIS publish nothing earlier than this. */
export const FIRST_YEAR = 2010;

export interface OverviewCache {
  get(key: string): CompanyOverview | undefined;
  set(key: string, overview: CompanyOverview): void;
}

/** Remembers overviews for a while, evicting the oldest past `maxEntries`. */
export function createOverviewCache({
  ttlMs = 10 * 60_000,
  maxEntries = 200,
}: { ttlMs?: number; maxEntries?: number } = {}): OverviewCache {
  const entries = new Map<
    string,
    { overview: CompanyOverview; expires: number }
  >();
  return {
    get(key) {
      const entry = entries.get(key);
      if (entry && entry.expires > Date.now()) return entry.overview;
      entries.delete(key);
      return undefined;
    },
    set(key, overview) {
      entries.delete(key);
      entries.set(key, { overview, expires: Date.now() + ttlMs });
      const oldest = entries.keys().next();
      if (entries.size > maxEntries && !oldest.done)
        entries.delete(oldest.value);
    },
  };
}

export function overviewPeriod(
  year: number | undefined,
  today: Date,
): OverviewPeriod {
  const to = isoDate(today);
  if (year === undefined) {
    const from = new Date(today);
    from.setUTCDate(from.getUTCDate() - 364);
    return { from: isoDate(from), to, year: null };
  }
  const end = `${year}-12-31`;
  return { from: `${year}-01-01`, to: end < to ? end : to, year };
}

/** The registers an overview reads, in the order progress names them. */
export const OVERVIEW_REGISTERS = ["GEMI", "KIMDIS", "Diavgeia"] as const;

/**
 * The calendar quarters covering a period, newest first. Registers are asked
 * for whole quarters and the answers trimmed to the period here, so the same
 * requests repeat from day to day and across periods, and the response cache
 * keeps answering them. A quarter fits within Diavgeia's 181-day limit.
 */
export function quarters(
  from: string,
  to: string,
): { from: string; to: string }[] {
  const result: { from: string; to: string }[] = [];
  let year = Number(from.slice(0, 4));
  let quarter = Math.floor((Number(from.slice(5, 7)) - 1) / 3);
  for (;;) {
    const start = `${year}-${String(quarter * 3 + 1).padStart(2, "0")}-01`;
    if (start > to) break;
    const end = new Date(Date.UTC(year, quarter * 3 + 3, 0));
    result.push({ from: start, to: isoDate(end) });
    quarter = (quarter + 1) % 4;
    if (quarter === 0) year++;
  }
  return result.reverse();
}

export async function loadCompanyOverview(
  sources: Sources,
  afm: string,
  period: OverviewPeriod,
  /** Called as each register finishes, for progress notifications. */
  onRead?: (register: (typeof OVERVIEW_REGISTERS)[number]) => void,
): Promise<Omit<CompanyOverview, "asOf">> {
  const read = <T>(
    register: (typeof OVERVIEW_REGISTERS)[number],
    pending: Promise<T>,
  ) => pending.finally(() => onRead?.(register));
  const [register, contracts, payments] = await Promise.all([
    read("GEMI", loadRegister(sources, afm)),
    read(
      "KIMDIS",
      settle(() => loadContracts(sources, afm, period)),
    ),
    read(
      "Diavgeia",
      settle(() => loadPayments(sources, afm, period)),
    ),
  ]);
  const name =
    (register.status === "found" ? register.company.name : null) ??
    contracts.name ??
    payments.name;

  return {
    view: "company",
    afm,
    name,
    period,
    register,
    contracts: contracts.section,
    payments: payments.section,
  };
}

async function loadRegister(
  sources: Sources,
  afm: string,
): Promise<RegisterSection> {
  if (!sources.gemi) return { status: "no-key" };
  try {
    const { searchResults } = await sources.gemi.searchCompanies({
      afm,
      size: 10,
    });
    const company =
      searchResults.find((result) => !result.isBranch) ?? searchResults[0];
    return company
      ? { status: "found", company: registerCompany(company) }
      : { status: "not-found" };
  } catch (error) {
    return { status: "error", message: describeError(error) };
  }
}

function registerCompany(company: GemiCompany): RegisterCompany {
  const street = [company.street, company.streetNumber].filter(Boolean);
  const town = [company.zipCode, company.city].filter(Boolean);
  const address = [street.join(" "), town.join(" ")].filter(Boolean);
  return {
    arGemi: company.arGemi,
    name: company.coNameEl,
    legalType: company.legalType?.descr ?? null,
    status: company.status?.descr ?? null,
    incorporationDate: company.incorporationDate ?? null,
    address: address.length ? address.join(", ") : null,
    objective: company.objective ?? null,
    activities: (company.activities ?? [])
      .filter((entry) => !entry.dtTo)
      .map((entry) => ({
        code: entry.activity.id,
        description: entry.activity.descr,
        type: entry.type ?? null,
      })),
    people: (company.persons ?? [])
      .filter((person) => !person.dtTo)
      .flatMap((person) => {
        const name = person.personName ?? person.businessName;
        return name
          ? [{ name, role: person.role ?? null, since: person.dtFrom ?? null }]
          : [];
      }),
  };
}

async function loadContracts(
  sources: Sources,
  afm: string,
  period: OverviewPeriod,
): Promise<{ data: ContractsData; name: string | null }> {
  const lists = await inQuarters(period, (quarter) =>
    sources.kimdis.listContracts(
      { vatNumber: afm, dateFrom: quarter.from, dateTo: quarter.to },
      { maxPages: MAX_PAGES_PER_QUARTER },
    ),
  );
  const contracts = unique(
    lists.flatMap((list) => list.contracts),
    (contract) => contract.referenceNumber,
  ).filter((contract) =>
    within(contract.submissionDate ?? contract.contractSignedDate, period),
  );

  let name: string | null = null;
  const items = contracts.map((contract) => {
    const member =
      contract.contractingDataDetails?.contractingMembersDataList?.find(
        (entry) => entry.vatNumber === afm,
      );
    // Authorities type names by hand, stray spaces included.
    name ??= member?.name?.replace(/\s+/g, " ").trim() || null;
    return {
      referenceNumber: contract.referenceNumber,
      title: contract.title ?? null,
      signedDate: contract.contractSignedDate?.slice(0, 10) ?? null,
      authority: contract.organization?.value ?? null,
      procedure: contract.procedureType?.value ?? null,
      amountWithoutVat: contract.totalCostWithoutVAT ?? null,
      cancelled: Boolean(contract.cancelled || contract.revoked),
    };
  });
  const complete = lists.every((list) => list.complete);
  const valueWithoutVat = items
    .filter((item) => !item.cancelled)
    .reduce((sum, item) => sum + (item.amountWithoutVat ?? 0), 0);
  return {
    data: {
      // A cut-short quarter is only known by its count, partial quarters included.
      total: complete
        ? items.length
        : lists.reduce((sum, list) => sum + list.total, 0),
      complete,
      valueWithoutVat,
      items,
    },
    name,
  };
}

async function loadPayments(
  sources: Sources,
  afm: string,
  period: OverviewPeriod,
): Promise<{ data: PaymentsData; name: string | null }> {
  const [lists, labels] = await Promise.all([
    inQuarters(period, (quarter) =>
      sources.diavgeia.listByReceiver(
        { receiverAfm: afm, ...quarter },
        { maxPages: MAX_PAGES_PER_QUARTER },
      ),
    ),
    // Without labels the widget shows the type codes, which is still usable.
    sources.decisionTypeLabels().catch(() => new Map<string, string>()),
  ]);
  const decisions = unique(
    lists.flatMap((list) => list.decisions),
    (decision) => decision.ada,
  ).filter((decision) => within(isoDate(new Date(decision.issueDate)), period));
  const complete = lists.every((list) => list.complete);

  // Each body types the receiver's name itself, so keep the commonest spelling.
  const names = new Map<string, number>();
  const payers = new Map<string, PaymentsData["topPayers"][number]>();
  const items: PaymentItem[] = decisions.map((decision) => {
    // A decision can pay several receivers; count only this company's share.
    const { names: spellings, amount } = diavgeiaReceiverShare(decision, afm);
    for (const spelling of spellings) {
      names.set(spelling, (names.get(spelling) ?? 0) + 1);
    }
    const payer = diavgeiaPayer(decision);
    const payerName = payer?.name ?? null;
    const revoked =
      decision.status === "REVOKED" || decision.status === "PENDING_REVOCATION";

    if (decision.decisionTypeId === PAYMENT_TYPE_ID && !revoked) {
      const key = payer?.afm ?? payerName ?? decision.organizationId;
      const entry = payers.get(key) ?? {
        afm: payer?.afm ?? null,
        name: payerName ?? decision.organizationId,
        count: 0,
        amount: 0,
      };
      entry.count++;
      entry.amount += amount ?? 0;
      payers.set(key, entry);
    }

    return {
      ada: decision.ada,
      subject: decision.subject,
      issueDate: isoDate(new Date(decision.issueDate)),
      typeId: decision.decisionTypeId,
      typeLabel: labels.get(decision.decisionTypeId) ?? decision.decisionTypeId,
      payer: payerName,
      revoked,
      amount,
    };
  });
  items.sort((a, b) => b.issueDate.localeCompare(a.issueDate));

  const types = new Map<string, PaymentsData["byType"][number]>();
  for (const item of items) {
    if (item.revoked) continue;
    const entry = types.get(item.typeId) ?? {
      typeId: item.typeId,
      label: item.typeLabel,
      count: 0,
      amount: 0,
    };
    entry.count++;
    entry.amount += item.amount ?? 0;
    types.set(item.typeId, entry);
  }

  return {
    data: {
      total: complete
        ? items.length
        : lists.reduce((sum, list) => sum + list.total, 0),
      complete,
      paid: types.get(PAYMENT_TYPE_ID)?.amount ?? 0,
      revoked: items.filter((item) => item.revoked).length,
      byType: [...types.values()].sort((a, b) => b.count - a.count),
      topPayers: [...payers.values()]
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 10),
      items,
    },
    name: [...names.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
  };
}

/** Runs `load` for each quarter of the period, a few at a time, newest first. */
async function inQuarters<T>(
  period: OverviewPeriod,
  load: (quarter: { from: string; to: string }) => Promise<T>,
): Promise<T[]> {
  const pending = quarters(period.from, period.to);
  const results: T[] = new Array(pending.length);
  let next = 0;
  await Promise.all(
    Array.from(
      { length: Math.min(PARALLEL_QUARTERS, pending.length) },
      async () => {
        while (next < pending.length) {
          const index = next++;
          results[index] = await load(pending[index]!);
        }
      },
    ),
  );
  return results;
}

/** Drops repeats, in case a record sits on the boundary of two quarters. */
function unique<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => !seen.has(key(item)) && seen.add(key(item)));
}

function within(date: string | null | undefined, period: OverviewPeriod) {
  const day = date?.slice(0, 10);
  return day !== undefined && day >= period.from && day <= period.to;
}

async function settle<T>(
  load: () => Promise<{ data: T; name: string | null }>,
): Promise<{ section: Section<T>; name: string | null }> {
  try {
    const { data, name } = await load();
    return { section: { status: "ok", ...data }, name };
  } catch (error) {
    return {
      section: { status: "error", message: describeError(error) },
      name: null,
    };
  }
}

/** A short reason for the widget and the model; never includes the GEMI key. */
function describeError(error: unknown): string {
  if (error instanceof SourceHttpError) {
    return `${error.source} answered HTTP ${error.status}`;
  }
  return error instanceof Error ? error.message : String(error);
}

export function summarizeOverview(overview: CompanyOverview): string {
  const { period, register, contracts, payments } = overview;
  const lines = [
    `${overview.name ?? "Unknown name"} (ΑΦΜ ${overview.afm}), ${
      period.year === null ? "last 12 months" : period.year
    }: ${period.from} to ${period.to}.`,
    `Data as of ${athensTime(overview.asOf)} (Athens time); call again with refresh: true for the latest.`,
  ];

  if (register.status === "found") {
    const { company } = register;
    lines.push(
      `GEMI: number ${company.arGemi}, ${[company.legalType, company.status]
        .filter(Boolean)
        .join(", ")}${
        company.incorporationDate
          ? `, incorporated ${company.incorporationDate}`
          : ""
      }.`,
    );
    if (company.address) lines.push(`Address: ${company.address}.`);
    if (company.people.length) {
      lines.push(
        `Current people: ${company.people
          .slice(0, 10)
          .map((person) =>
            person.role ? `${person.name} (${person.role})` : person.name,
          )
          .join("; ")}.`,
      );
    }
  } else if (register.status === "no-key") {
    lines.push("GEMI: not checked, because no GEMI API key is configured.");
  } else if (register.status === "not-found") {
    lines.push("GEMI: no company with this tax ID.");
  } else {
    lines.push(`GEMI: lookup failed (${register.message}).`);
  }

  if (contracts.status === "error") {
    lines.push(`KIMDIS contracts: lookup failed (${contracts.message}).`);
  } else if (contracts.total === 0) {
    lines.push("KIMDIS contracts: none.");
  } else {
    const largest = [...contracts.items]
      .filter((item) => !item.cancelled && item.amountWithoutVat !== null)
      .sort((a, b) => (b.amountWithoutVat ?? 0) - (a.amountWithoutVat ?? 0))
      .slice(0, 5);
    lines.push(
      `KIMDIS contracts: ${contracts.total}${
        contracts.complete
          ? ""
          : ` (only the latest ${contracts.items.length} read)`
      }, worth ${euros(contracts.valueWithoutVat)} before VAT.`,
      ...largest.map(
        (item) =>
          `- ${euros(item.amountWithoutVat ?? 0)}: ${item.title ?? item.referenceNumber} (${item.authority ?? "unknown authority"}, ${item.signedDate ?? "undated"})`,
      ),
    );
  }

  if (payments.status === "error") {
    lines.push(`Diavgeia decisions: lookup failed (${payments.message}).`);
  } else if (payments.total === 0) {
    lines.push("Diavgeia decisions naming it as receiver: none.");
  } else {
    lines.push(
      `Diavgeia decisions naming it as receiver: ${payments.total}${
        payments.complete ? "" : ` (only ${payments.items.length} read)`
      }. Amounts count only this company's share of each decision${
        payments.revoked
          ? `; ${payments.revoked} revoked decisions are left out`
          : ""
      }.`,
      ...payments.byType.map(
        (type) =>
          // Awards and similar decisions carry no beneficiary amount.
          `- ${type.label} (${type.typeId}): ${type.count}${type.amount ? `, ${euros(type.amount)}` : ""}`,
      ),
    );
    if (payments.topPayers.length) {
      lines.push(
        `Largest payers by finalised payments: ${payments.topPayers
          .slice(0, 5)
          .map(
            (payer) => `${payer.name} ${euros(payer.amount)} (${payer.count})`,
          )
          .join("; ")}.`,
      );
    }
  }

  lines.push(
    "Sources: GEMI business register (ODC-BY 1.0), KIMDIS and Diavgeia open data.",
  );
  return lines.join("\n");
}

const euroFormat = new Intl.NumberFormat("el-GR", {
  style: "currency",
  currency: "EUR",
});

const athensFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Athens",
});

function athensTime(iso: string): string {
  return athensFormat.format(new Date(iso));
}

function euros(amount: number): string {
  return euroFormat.format(amount);
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
