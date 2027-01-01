// Searching KIMDIS by who buys, who sells, how, what and for how much: award
// decisions, contracts or calls for tender, with the price of each item.

import { isBlankAfm } from "@mitroo/sources/afm";
import {
  KIMDIS_PROCEDURES,
  type KimdisAward,
  type KimdisAwardSearch,
  type KimdisContract,
  type KimdisItem,
  type KimdisListOptions,
  type KimdisNotice,
} from "@mitroo/sources/kimdis";
import type { PublicBody } from "../shared/body";
import type { OverviewPeriod } from "../shared/overview";
import { inQuarters, quarters, unique, within } from "./periods";
import type { Sources } from "./sources";
import { commonName } from "./tax-id";
import { mergeRefiled } from "./tenders";
import { euros, fold, plural } from "./text";
import { rarestStem, searchStems } from "./titles";

/** Up to 500 acts read per quarter; only the largest bodies file more. */
const MAX_PAGES_PER_QUARTER = 10;
/**
 * After this, no further pages are read: a year of fuel awards took 65 seconds
 * (31 December 2026), and some clients give up on a tool after a minute.
 */
const READ_FOR_MS = 40_000;
/** KIMDIS refuses requests that come faster. */
const PARALLEL_QUARTERS = 2;
/** Three years, which is 12 quarters or more to ask KIMDIS for. */
export const MAX_SEARCH_DAYS = 3 * 366;
/** What fits in one answer with its items; `page` brings the rest. */
const PAGE_SIZE = 40;
const TOP_PARTIES = 10;
const MAX_ITEMS = 3;
/** Titles and descriptions can be whole paragraphs of the decision. */
const MAX_TEXT = 140;

export const PROCUREMENT_KINDS = ["awards", "contracts", "tenders"] as const;
export type ProcurementKind = (typeof PROCUREMENT_KINDS)[number];
export type Procedure = keyof typeof KIMDIS_PROCEDURES;
export const PROCEDURES = Object.keys(KIMDIS_PROCEDURES) as [
  Procedure,
  ...Procedure[],
];

export interface ContractFilters {
  kind: ProcurementKind;
  body: PublicBody | null;
  /** By tax ID, or by part of the name as KIMDIS has it. */
  contractor: { afm: string } | { name: string } | null;
  procedure?: Procedure;
  subject?: string;
  cpv?: string[];
  minAmount?: number;
  maxAmount?: number;
  period: OverviewPeriod;
}

interface Party {
  key: string;
  /** A contractor's tax ID, if it has one. */
  afm?: string;
  name: string;
}

interface Act {
  referenceNumber: string;
  title: string;
  date: string | null;
  authority: Party | null;
  contractors: Party[];
  procedure: string | null;
  amount: number | null;
  items: KimdisItem[];
  cancelled: boolean;
  /** Restates the value of the act it amends, so it is not added again. */
  amendment: boolean;
}

export interface ContractSearch {
  filters: ContractFilters;
  acts: Act[];
  /** How many KIMDIS had before the filters mitroo applies itself. */
  listed: number;
  read: number;
  complete: boolean;
  /** Whether KIMDIS looked for the subject, which it does in titles only. */
  titlesOnly: boolean;
}

export async function findContracts(
  sources: Sources,
  filters: ContractFilters,
  onQuarter?: () => void,
  now: () => number = Date.now,
): Promise<ContractSearch> {
  const startedAt = now();
  const enough = () => now() - startedAt > READ_FOR_MS;
  const { kind, body, contractor, period } = filters;
  // One body's or company's acts are few enough to read and match here, in
  // the items too: many are titled only "ΑΠΟΦΑΣΗ ΔΗΜΑΡΧΟΥ".
  const titlesOnly = !body && !contractor;
  const stems = searchStems(filters.subject);
  const search = {
    organizations: body ? [body.uid] : undefined,
    procedureType: filters.procedure && KIMDIS_PROCEDURES[filters.procedure],
    cpvItems: titlesOnly ? filters.cpv : undefined,
    ...(contractor &&
      ("afm" in contractor
        ? { vatNumber: contractor.afm }
        : // KIMDIS caps contractor names in searches at 30 characters.
          { contractorName: contractor.name.slice(0, 30) })),
  };
  const read = (
    title: string | undefined,
    quarter: { from: string; to: string },
    maxPages: number,
  ) =>
    readActs(
      sources,
      kind,
      { ...search, title, dateFrom: quarter.from, dateTo: quarter.to },
      { maxPages, enough },
    );
  const [newest] = quarters(period.from, period.to);
  const title = titlesOnly
    ? await rarestStem(stems, async (word) =>
        newest ? (await read(word, newest, 1)).total : 0,
      )
    : undefined;
  const lists = await inQuarters(period, PARALLEL_QUARTERS, async (quarter) => {
    const list = await read(title, quarter, MAX_PAGES_PER_QUARTER);
    onQuarter?.();
    return list;
  });
  const acts = unique(
    lists.flatMap((list) => list.acts),
    (act) => act.referenceNumber,
  );
  const wanted = matcher(
    filters,
    // KIMDIS has looked for one word already.
    titlesOnly && stems.length < 2 ? [] : stems,
    titlesOnly,
  );
  return {
    filters,
    acts: acts
      .filter((act) => within(act.date, period) && wanted(act))
      .sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0)),
    listed: lists.reduce((sum, list) => sum + list.total, 0),
    read: acts.length,
    complete: lists.every((list) => list.complete),
    titlesOnly,
  };
}

/** One quarter of awards, contracts or calls for tender. */
async function readActs(
  sources: Sources,
  kind: ProcurementKind,
  search: KimdisAwardSearch,
  options: KimdisListOptions,
): Promise<{ acts: Act[]; total: number; complete: boolean }> {
  if (kind === "awards") {
    const { awards, ...rest } = await sources.kimdis.listAwards(
      search,
      options,
    );
    return { ...rest, acts: awards.map(fromAward) };
  }
  if (kind === "contracts") {
    const { contracts, ...rest } = await sources.kimdis.listContracts(
      search,
      options,
    );
    return { ...rest, acts: contracts.map(fromContract) };
  }
  const { notices, ...rest } = await sources.kimdis.listNotices(
    search,
    options,
  );
  return {
    ...rest,
    acts: mergeRefiled(notices).map(({ notice }) => fromNotice(notice)),
  };
}

function matcher(
  filters: ContractFilters,
  stems: string[],
  titlesOnly: boolean,
) {
  const { minAmount = -Infinity, maxAmount = Infinity } = filters;
  const priced = minAmount > -Infinity || maxAmount < Infinity;
  const words = stems.map(fold);
  // A code covers those under it: 09000000 is all fuel, 09134100 diesel.
  const codes = titlesOnly
    ? []
    : (filters.cpv ?? []).map((code) =>
        code.slice(0, 8).replace(/0+$/, "").padEnd(2, "0"),
      );
  return (act: Act): boolean => {
    if (priced) {
      if (act.amount === null) return false;
      if (act.amount < minAmount || act.amount > maxAmount) return false;
    }
    const cpvs = act.items.flatMap((item) => item.cpvs ?? []);
    if (
      codes.length &&
      !cpvs.some(({ key }) => codes.some((code) => key.startsWith(code)))
    ) {
      return false;
    }
    if (!words.length) return true;
    const about = fold(
      [
        act.title,
        ...act.items.map((item) => item.shortDescription ?? ""),
        ...cpvs.map(({ value }) => value),
      ].join(" "),
    );
    return words.every((word) => about.includes(word));
  };
}

function fromAward(award: KimdisAward): Act {
  return {
    ...shared(award),
    contractors: contractorsOf(award),
    procedure: award.procedureType?.value ?? null,
    items: award.objectDetailsList ?? [],
    amendment: Boolean(award.amendPreviousAuction),
  };
}

function fromContract(contract: KimdisContract): Act {
  return {
    ...shared(contract),
    contractors: contractorsOf(contract),
    procedure: contract.procedureType?.value ?? null,
    items: contract.objectDetailsList ?? [],
    amendment: Boolean(contract.prevReferenceNo),
  };
}

function fromNotice(notice: KimdisNotice): Act {
  return {
    ...shared(notice),
    contractors: [],
    procedure: notice.typeOfProcedure?.value ?? null,
    items: notice.objectDetails ?? [],
    amendment: false,
  };
}

function shared(act: KimdisAward | KimdisContract | KimdisNotice) {
  return {
    referenceNumber: act.referenceNumber,
    title: act.title?.trim() || act.referenceNumber,
    date: act.submissionDate?.slice(0, 10) ?? null,
    authority: act.organization
      ? { key: act.organization.key, name: act.organization.value }
      : null,
    amount: act.totalCostWithoutVAT ?? null,
    cancelled: Boolean(act.cancelled || act.revoked),
  };
}

function contractorsOf(act: KimdisAward | KimdisContract): Party[] {
  const members = act.contractingDataDetails?.contractingMembersDataList ?? [];
  return unique(
    members.flatMap(({ vatNumber, name }) => {
      const label = name?.replace(/\s+/g, " ").trim();
      const filed = vatNumber?.trim();
      const afm = filed && !isBlankAfm(filed) ? filed : undefined;
      const key = afm ?? (label && fold(label));
      return key ? [{ key, afm, name: label || key }] : [];
    }),
    (party) => party.key,
  );
}

const NOUN: Record<ProcurementKind, string> = {
  awards: "award decision",
  contracts: "contract",
  tenders: "call for tender",
};

export function describeContracts(search: ContractSearch, page = 1): string {
  const { filters, acts, complete } = search;
  const { kind, body, contractor, period } = filters;
  const noun = (count: number) =>
    kind === "tenders"
      ? `${count} ${count === 1 ? "call" : "calls"} for tender`
      : plural(count, NOUN[kind]);
  const scope = [
    filters.procedure && `by ${filters.procedure.replaceAll("_", " ")}`,
    body && `of ${body.name} (uid ${body.uid})`,
    contractor &&
      `to ${"afm" in contractor ? `ΑΦΜ ${contractor.afm}` : `contractors named "${contractor.name}"`}`,
    filters.subject && `about "${filters.subject}"`,
    filters.cpv?.length && `with CPV ${filters.cpv.join(", ")}`,
    filters.minAmount !== undefined && `from ${euros(filters.minAmount)}`,
    filters.maxAmount !== undefined && `up to ${euros(filters.maxAmount)}`,
    `filed in KIMDIS ${period.from} to ${period.to}`,
  ]
    .filter(Boolean)
    .join(" ");
  const partial = complete
    ? null
    : `Only part was read: KIMDIS lists ${search.listed} and ${search.read} were read, the newest of each quarter, so every count and sum here is a lower bound. A shorter period or one more filter reads them all.`;
  const looked =
    search.titlesOnly && (filters.subject || filters.cpv?.length)
      ? "Without a body or a contractor, KIMDIS finds the subject in titles only and CPV codes only as given, without those under them, and many titles do not say what was bought: there may be more."
      : null;

  if (!acts.length) {
    return [`No ${NOUN[kind]} ${scope}.`, partial, looked]
      .filter(Boolean)
      .join("\n");
  }

  const counted = acts.filter((act) => !act.cancelled && !act.amendment);
  const left = [
    count(acts, (act) => act.cancelled, "cancelled"),
    count(acts, (act) => act.amendment && !act.cancelled, "amending another"),
  ].filter(Boolean);
  const pages = Math.ceil(acts.length / PAGE_SIZE);
  const shown = acts.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  return [
    `${noun(acts.length)} ${scope}, worth ${euros(sum(counted))} before VAT.${
      left.length ? ` The sum leaves out ${left.join(" and ")}.` : ""
    }`,
    partial,
    looked,
    kind !== "tenders" && !(contractor && "afm" in contractor)
      ? topParties(
          "Contractors with the most",
          counted.flatMap((act) =>
            // Several contractors share one value, and KIMDIS gives no split.
            act.contractors.length === 1
              ? [{ party: act.contractors[0]!, act }]
              : [],
          ),
          contractorName,
        )
      : null,
    body
      ? null
      : topParties(
          "Public bodies with the most",
          counted.flatMap((act) =>
            act.authority ? [{ party: act.authority, act }] : [],
          ),
          (party) => `${party.name} (uid ${party.key})`,
        ),
    shown.length
      ? `Largest first${pages > 1 ? `, page ${page} of ${pages}` : ""}:`
      : `There is no page ${page}: the last is ${pages}.`,
    ...shown.map((act) => line(act, filters)),
    pages > page
      ? `${acts.length - page * PAGE_SIZE} more: call again with page ${page + 1}.`
      : null,
    `Amounts are before VAT, titles and descriptions as the body wrote them. A price "each" is the cost divided by the quantity filed; "1 Τεμάχιο" often stands for a whole job, whose real quantities are in the document: read_document opens it by its ΑΔΑΜ.`,
  ]
    .filter(Boolean)
    .join("\n");
}

function count(acts: Act[], test: (act: Act) => boolean, what: string) {
  const found = acts.filter(test).length;
  return found ? `${found} ${what}` : null;
}

function sum(acts: Act[]): number {
  return acts.reduce((total, act) => total + (act.amount ?? 0), 0);
}

function topParties(
  heading: string,
  pairs: { party: Party; act: Act }[],
  label: (party: Party) => string,
): string | null {
  const byParty = new Map<
    string,
    { party: Party; names: Map<string, number>; acts: Act[] }
  >();
  for (const { party, act } of pairs) {
    const entry = byParty.get(party.key) ?? {
      party,
      names: new Map<string, number>(),
      acts: [],
    };
    entry.names.set(party.name, (entry.names.get(party.name) ?? 0) + 1);
    entry.acts.push(act);
    byParty.set(party.key, entry);
  }
  if (byParty.size < 2) return null;
  const ranked = [...byParty.values()].sort(
    (a, b) => sum(b.acts) - sum(a.acts),
  );
  return `${heading}, of ${ranked.length}: ${ranked
    .slice(0, TOP_PARTIES)
    .map(
      ({ party, names, acts }) =>
        `${label({ ...party, name: commonName(names) ?? party.name })} ${euros(sum(acts))} in ${acts.length}`,
    )
    .join("; ")}.`;
}

function contractorName({ name, afm }: Party): string {
  return afm ? `${name} (ΑΦΜ ${afm})` : name;
}

function line(act: Act, filters: ContractFilters): string {
  const facts = [
    act.date,
    act.amount === null ? "no amount" : euros(act.amount),
    !filters.body && act.authority?.name,
    act.contractors.length > 0 &&
      `to ${act.contractors
        .slice(0, MAX_ITEMS)
        .map(contractorName)
        .join(" and ")}${
        act.contractors.length > MAX_ITEMS
          ? ` and ${act.contractors.length - MAX_ITEMS} more`
          : ""
      }`,
    !filters.procedure && act.procedure?.toLowerCase(),
    act.cancelled && "CANCELLED",
    act.amendment && "amends another",
  ].filter(Boolean);
  const items = act.items.slice(0, MAX_ITEMS).map(describeItem);
  if (act.items.length > MAX_ITEMS) {
    items.push(`${act.items.length - MAX_ITEMS} more`);
  }
  return `- ${act.referenceNumber}, ${facts.join(", ")}: ${short(act.title)}${
    items.length ? `\n  Items: ${items.join("; ")}` : ""
  }`;
}

const decimal = new Intl.NumberFormat("el-GR", { maximumFractionDigits: 3 });

function describeItem(item: KimdisItem): string {
  const { quantity, costWithoutVAT: cost } = item;
  const price =
    cost == null
      ? ""
      : quantity && quantity !== 1
        ? `, ${euros(cost)} = ${unitPrice(cost / quantity)} each`
        : `, ${euros(cost)}`;
  const what = item.shortDescription?.trim() || item.cpvs?.[0]?.value || "";
  return `${quantity ? decimal.format(quantity) : "?"} ${item.type?.value ?? ""} "${short(what)}"${price}`;
}

/** Four decimals below a euro, as fuel and paper are priced. */
function unitPrice(amount: number): string {
  return amount < 1
    ? `${new Intl.NumberFormat("el-GR", { maximumFractionDigits: 4 }).format(amount)} €`
    : euros(amount);
}

function short(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > MAX_TEXT ? `${line.slice(0, MAX_TEXT)}…` : line;
}
