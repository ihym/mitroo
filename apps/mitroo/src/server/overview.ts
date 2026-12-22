// Builds a company overview from the public registers, then the text summary
// the model reads in place of the widget's data.

import { diavgeiaPayer, diavgeiaReceiverShare } from "@mitroo/sources/diavgeia";
import {
  PAYMENT_TYPE_ID,
  type CompanyOverview,
  type ContractItem,
  type ContractsData,
  type OverviewPeriod,
  type PaymentItem,
  type PaymentsData,
  type RegisterSection,
  type Section,
} from "../shared/overview";
import { describeDebts, loadDebts } from "./debts";
import { describeError } from "./errors";
import { fold } from "./text";
import { inQuarters, isoDate, unique, within } from "./periods";
import { describeRegister, loadRegister } from "./register";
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

/**
 * How long an overview waits for GEMI. Overloaded, its search took 43 to 56
 * seconds (checked 20 November 2026), and with retries the whole overview
 * stood blank for minutes while the other registers had answered.
 */
const GEMI_DEADLINE_MS = 40_000;

/**
 * The GEMI section, or why it is missing, within `deadlineMs`. The lookup is
 * not cancelled at the deadline: its answer still reaches the cache, so the
 * same question a minute later is answered at once.
 */
export async function registerWithin(
  sources: Sources,
  afm: string,
  deadlineMs: number,
): Promise<RegisterSection> {
  const wait = sources.gemiWait(deadlineMs);
  const lookup = loadRegister(sources, afm).then((section) => {
    if (section.status !== "error") sources.gemiAnswered(true);
    return section;
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => {
    timer = setTimeout(() => resolve("late"), wait);
  });
  try {
    const section = await Promise.race([lookup, late]);
    if (section !== "late") return section;
    sources.gemiAnswered(false);
    return {
      status: "error",
      message: `GEMI did not answer within ${wait / 1000} seconds${
        wait < deadlineMs ? ", having missed its deadline a moment ago" : ""
      }`,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Whether a contract's title says it changes an earlier one: τροποποίηση
 * (or τροποπ., τροπ.), παράταση, υποκατάσταση, συμπληρωματική, Σ.Σ.Ε.
 * Some are filed without the link to the contract they change. "Με
 * δικαίωμα προαίρεσης" marks a new contract with an option, so it is not
 * one of them. Word edges are letters, not \b, which knows only Latin.
 */
export function titledAsAmendment(title: string): boolean {
  return /ΤΡΟΠΟΠ|(?<!\p{L})ΤΡΟΠ(?!\p{L})|ΠΑΡΑΤΑΣ|ΥΠΟΚΑΤΑΣΤΑΣ|ΣΥΜΠΛΗΡΩΜΑΤΙΚ|(?<!\p{L})Σ\.\s?Σ\.\s?Ε(?!\p{L})/u.test(
    fold(title),
  );
}

/** The registers an overview reads, in the order progress names them. */
export const OVERVIEW_REGISTERS = [
  "GEMI",
  "KIMDIS",
  "Diavgeia",
  "ΑΑΔΕ",
] as const;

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
  const [register, contracts, payments, debts] = await Promise.all([
    read("GEMI", registerWithin(sources, afm, GEMI_DEADLINE_MS)),
    read(
      "KIMDIS",
      settle(() => loadContracts(sources, afm, period)),
    ),
    read(
      "Diavgeia",
      settle(() => loadPayments(sources, afm, period)),
    ),
    read("ΑΑΔΕ", loadDebts(sources, afm)),
  ]);
  const name =
    (register.status === "found" ? register.company.name : null) ??
    commonest(contracts.names, payments.names) ??
    (debts.status === "listed" ? debts.name : null);

  return {
    view: "company",
    afm,
    name,
    period,
    register,
    contracts: contracts.section,
    payments: payments.section,
    debts,
  };
}

async function loadContracts(
  sources: Sources,
  afm: string,
  period: OverviewPeriod,
): Promise<{ data: ContractsData; names: Map<string, number> }> {
  const lists = await inQuarters(period, PARALLEL_QUARTERS, (quarter) =>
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

  // Authorities type the contractor's name by hand, and one may attach
  // another firm's name to this tax ID, so count the spellings.
  const names = new Map<string, number>();
  const items = contracts.map((contract): ContractItem => {
    const members =
      contract.contractingDataDetails?.contractingMembersDataList ?? [];
    const member = members.find((entry) => entry.vatNumber === afm);
    const spelling = member?.name?.replace(/\s+/g, " ").trim();
    if (spelling) names.set(spelling, (names.get(spelling) ?? 0) + 1);
    return {
      referenceNumber: contract.referenceNumber,
      title: contract.title ?? null,
      signedDate: contract.contractSignedDate?.slice(0, 10) ?? null,
      filedDate: contract.submissionDate?.slice(0, 10) ?? null,
      authority: contract.organization?.value ?? null,
      procedure: contract.procedureType?.value ?? null,
      amountWithoutVat: contract.totalCostWithoutVAT ?? null,
      cancelled: Boolean(contract.cancelled || contract.revoked),
      amendment: Boolean(contract.prevReferenceNo),
      titledAmendment:
        !contract.prevReferenceNo && titledAsAmendment(contract.title ?? ""),
      joint: members.length > 1,
    };
  });
  // Quarters arrive in parallel, so put the list back in filing order.
  items.sort((a, b) => (b.filedDate ?? "").localeCompare(a.filedDate ?? ""));
  const complete = lists.every((list) => list.complete);
  // Each contract once: amendments restate an earlier contract's value (or,
  // activating an option, add to it), so only original contracts count.
  const counted = items.filter((item) => !item.amendment);
  const value = (joint: boolean) =>
    counted
      .filter((item) => !item.cancelled && item.joint === joint)
      .reduce((sum, item) => sum + (item.amountWithoutVat ?? 0), 0);
  return {
    data: {
      // A cut-short quarter is only known by its count, partial quarters included.
      total: complete
        ? items.length
        : lists.reduce((sum, list) => sum + list.total, 0),
      complete,
      contracts: counted.length,
      amendments: items.length - counted.length,
      valueWithoutVat: value(false),
      jointValueWithoutVat: value(true),
      titledAmendments: {
        count: counted.filter((item) => item.titledAmendment).length,
        valueWithoutVat: counted
          .filter((item) => item.titledAmendment && !item.cancelled)
          .reduce((sum, item) => sum + (item.amountWithoutVat ?? 0), 0),
      },
      items,
    },
    names,
  };
}

async function loadPayments(
  sources: Sources,
  afm: string,
  period: OverviewPeriod,
): Promise<{ data: PaymentsData; names: Map<string, number> }> {
  const [lists, labels] = await Promise.all([
    inQuarters(period, PARALLEL_QUARTERS, (quarter) =>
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
  // Some decisions name no payer; the body that issued them pays, and the
  // list of bodies (2.5 MB, cached) names it. Read it only when needed.
  const bodies = decisions.some((decision) => !diavgeiaPayer(decision)?.name)
    ? new Map(
        (await sources.organizations().catch(() => [])).map((body) => [
          body.uid,
          body,
        ]),
      )
    : new Map();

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
    const issuer = bodies.get(decision.organizationId);
    const payerName = payer?.name ?? issuer?.label ?? null;
    const payerAfm = payer?.afm ?? issuer?.vatNumber ?? null;
    const revoked =
      decision.status === "REVOKED" || decision.status === "PENDING_REVOCATION";

    if (decision.decisionTypeId === PAYMENT_TYPE_ID && !revoked) {
      const key = payerAfm ?? payerName ?? decision.organizationId;
      const entry = payers.get(key) ?? {
        afm: payerAfm,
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
    names,
  };
}

/** The spelling used most, across every register's counts. */
function commonest(...counts: Map<string, number>[]): string | null {
  const total = new Map<string, number>();
  for (const names of counts) {
    for (const [name, count] of names) {
      total.set(name, (total.get(name) ?? 0) + count);
    }
  }
  return [...total].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

async function settle<T>(
  load: () => Promise<{ data: T; names: Map<string, number> }>,
): Promise<{ section: Section<T>; names: Map<string, number> }> {
  try {
    const { data, names } = await load();
    return { section: { status: "ok", ...data }, names };
  } catch (error) {
    return {
      section: { status: "error", message: describeError(error) },
      names: new Map(),
    };
  }
}

export function summarizeOverview(overview: CompanyOverview): string {
  const { period, register, contracts, payments, debts } = overview;
  const lines = [
    `${overview.name ?? "Unknown name"} (ΑΦΜ ${overview.afm}), ${
      period.year === null ? "last 12 months" : period.year
    }: ${period.from} to ${period.to}.`,
    `Data as of ${athensTime(overview.asOf)} (Athens time); call again with refresh: true for the latest.`,
  ];

  lines.push(...describeRegister(register));

  if (contracts.status === "error") {
    lines.push(`KIMDIS contracts: lookup failed (${contracts.message}).`);
  } else if (contracts.total === 0) {
    lines.push("KIMDIS contracts: none.");
  } else {
    const largest = [...contracts.items]
      .filter(
        (item) =>
          !item.cancelled && !item.amendment && item.amountWithoutVat !== null,
      )
      .sort((a, b) => (b.amountWithoutVat ?? 0) - (a.amountWithoutVat ?? 0))
      .slice(0, 5);
    const read = contracts.complete
      ? ""
      : ` (only the latest ${contracts.items.length} of ${contracts.total} KIMDIS acts read)`;
    const joint = contracts.items.filter(
      (item) => item.joint && !item.amendment,
    ).length;
    lines.push(
      `KIMDIS contracts: ${contracts.contracts}${read}, worth ${euros(contracts.valueWithoutVat)} before VAT signed alone${
        joint
          ? `, plus ${joint} signed with other contractors worth ${euros(contracts.jointValueWithoutVat)} in all, which KIMDIS does not split`
          : ""
      }.${
        contracts.titledAmendments.count
          ? ` Of the contracts counted, ${contracts.titledAmendments.count} worth ${euros(contracts.titledAmendments.valueWithoutVat)} before VAT are titled as amendments of earlier ones, which KIMDIS does not link: counted, since some add money, but some only restate an earlier value.`
          : ""
      }${
        contracts.amendments
          ? ` Also ${contracts.amendments === 1 ? "1 amendment to a contract" : `${contracts.amendments} amendments to contracts`}, not counted: KIMDIS restates a contract's value in each, and an option they activate adds an amount these totals leave out.`
          : ""
      }`,
      ...largest.map(
        (item) =>
          `- ${euros(item.amountWithoutVat ?? 0)}${item.joint ? " (joint)" : ""}${item.titledAmendment ? " (titled as an amendment)" : ""}: ${item.title ?? item.referenceNumber} (${item.authority ?? "unknown authority"}, signed ${item.signedDate ?? "undated"}, ΑΔΑΜ ${item.referenceNumber})`,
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
    const among = payments.complete
      ? ""
      : ` among the ${payments.items.length} decisions read, so a lower bound`;
    if (payments.topPayers.length) {
      lines.push(
        `Largest payers by finalised payments${among}: ${payments.topPayers
          .slice(0, 5)
          .map(
            (payer) => `${payer.name} ${euros(payer.amount)} (${payer.count})`,
          )
          .join("; ")}.`,
      );
    }
    const largest = payments.items
      .filter(
        (item) =>
          item.typeId === PAYMENT_TYPE_ID && !item.revoked && item.amount,
      )
      .sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0))
      .slice(0, 3);
    if (largest.length) {
      lines.push(
        `Largest finalised payments${among}, with the ΑΔΑ read_document opens: ${largest
          .map(
            (item) =>
              `${euros(item.amount ?? 0)} from ${item.payer ?? "an unnamed body"} on ${item.issueDate} (ΑΔΑ ${item.ada})`,
          )
          .join("; ")}.`,
      );
    }
  }

  lines.push(...describeDebts(debts));

  if (
    [register, contracts, payments, debts].some(
      (section) => section.status === "error",
    )
  ) {
    lines.push(RETRY);
  }
  lines.push(
    "Sources: GEMI business register (ODC-BY 1.0), KIMDIS and Diavgeia open data, ΑΑΔΕ's published list of debtors.",
  );
  return lines.join("\n");
}

/** For the model, which otherwise retries with refresh. */
export const RETRY =
  "A register failed to answer. Tell the person, and suggest asking again in a minute rather than calling again now: the registers that answered are then reused, with GEMI's late answer if it came, while refresh would ask them all again, GEMI's 8 requests a minute included.";

const euroFormat = new Intl.NumberFormat("el-GR", {
  style: "currency",
  currency: "EUR",
});

const athensFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Athens",
});

export function athensTime(iso: string): string {
  return athensFormat.format(new Date(iso));
}

function euros(amount: number): string {
  return euroFormat.format(amount);
}
