// Client for the Diavgeia OpenData API, where public bodies publish their
// decisions and payments. No key is needed. It answers wrong queries with
// fewer results rather than an error, so the checks below throw instead.

import { z } from "zod";
import { readJson, send, type TransportOptions } from "./http";

const SOURCE = "Diavgeia";
export const DIAVGEIA_BASE_URL = "https://diavgeia.gov.gr/opendata";

export const diavgeiaDecisionSchema = z.object({
  /** The decision's unique ID (ΑΔΑ). */
  ada: z.string(),
  protocolNumber: z.string().nullish(),
  subject: z.string(),
  /** Milliseconds since the epoch. */
  issueDate: z.number(),
  organizationId: z.string(),
  decisionTypeId: z.string(),
  /** PUBLISHED, or REVOKED (and PENDING_REVOCATION) when a body withdrew it. */
  status: z.string().nullish(),
  url: z.string().nullish(),
  documentUrl: z.string().nullish(),
  // The fields depend on the decision type; read them with the helpers below.
  extraFieldValues: z.record(z.string(), z.unknown()).nullish(),
});

const searchResultSchema = z.object({
  info: z.object({
    query: z.string().nullish(),
    page: z.number(),
    size: z.number(),
    actualSize: z.number(),
    total: z.number(),
  }),
  decisions: z.array(diavgeiaDecisionSchema),
});

const beneficiarySchema = z.object({
  sponsorAFMName: z
    .object({ afm: z.string().nullish(), name: z.string().nullish() })
    .nullish(),
  expenseAmount: z
    .object({ amount: z.number(), currency: z.string() })
    .nullish(),
  cpv: z.string().nullish(),
});

const partySchema = z.object({
  afm: z.string().nullish(),
  name: z.string().nullish(),
});

const moneySchema = z.object({ amount: z.number(), currency: z.string() });

const budgetLineSchema = z.object({
  sponsorAFMName: partySchema.nullish(),
  amountWithVAT: z.number().nullish(),
});

const organizationSchema = z.object({
  uid: z.string(),
  label: z.string(),
  abbreviation: z.string().nullish(),
  category: z.string().nullish(),
  vatNumber: z.string().nullish(),
  supervisorLabel: z.string().nullish(),
});

const decisionTypeSchema = z.object({
  uid: z.string(),
  label: z.string(),
  parent: z.string().nullish(),
});

export type DiavgeiaDecision = z.infer<typeof diavgeiaDecisionSchema>;
export type DiavgeiaSearchResult = z.infer<typeof searchResultSchema>;
export type DiavgeiaBeneficiary = z.infer<typeof beneficiarySchema>;
export type DiavgeiaParty = z.infer<typeof partySchema>;
export type DiavgeiaDecisionType = z.infer<typeof decisionTypeSchema>;
export type DiavgeiaOrganization = z.infer<typeof organizationSchema>;

export interface DiavgeiaReceiverSearch {
  /** The receiving company's tax ID. */
  receiverAfm: string;
  /**
   * YYYY-MM-DD. Give both dates or neither; without them Diavgeia searches the
   * last six months. A range longer than 181 days fails; see
   * diavgeiaDateWindows.
   */
  from?: string;
  to?: string;
  page?: number;
  size?: number;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Builds the advanced-search query; the plain `afm` parameter is ignored by Diavgeia. */
export function diavgeiaReceiverQuery(search: DiavgeiaReceiverSearch): string {
  return withDates(receiverMatch(search.receiverAfm), search.from, search.to);
}

/**
 * Quoted, since Diavgeia refuses a bare tax ID that starts with 0 as a
 * syntax error, and nine digits, since one without its zeros matches nothing.
 */
function receiverMatch(afm: string): string {
  return `receiverAFM:"${afm.padStart(9, "0")}"`;
}

/** Adds an issue-date range to an advanced-search match, checking the dates. */
function withDates(match: string, from?: string, to?: string): string {
  if (from === undefined && to === undefined) return match;
  if (!from || !to) {
    throw new Error("Diavgeia search needs both from and to, or neither");
  }
  if (!DATE.test(from) || !DATE.test(to)) {
    throw new Error("Diavgeia search dates must be YYYY-MM-DD");
  }
  return `${match} AND issueDate:[DT(${from}T00:00:00) TO DT(${to}T23:59:59)]`;
}

/**
 * Matches one organization's decisions, optionally of one type. Values are
 * checked rather than escaped, so nothing else can slip into the query.
 */
export function diavgeiaOrganizationMatch(
  organizationUid: string,
  decisionTypeUid?: string,
): string {
  if (!/^\d+$/.test(organizationUid)) {
    throw new Error(`Not a Diavgeia organization id: ${organizationUid}`);
  }
  if (
    decisionTypeUid !== undefined &&
    !/^[\p{L}\d.]+$/u.test(decisionTypeUid)
  ) {
    throw new Error(`Not a Diavgeia decision type: ${decisionTypeUid}`);
  }
  return decisionTypeUid
    ? `organizationUid:"${organizationUid}" AND decisionTypeUid:"${decisionTypeUid}"`
    : `organizationUid:"${organizationUid}"`;
}

export interface DiavgeiaDecisionFilters {
  organizationUid?: string;
  /** Any of these, such as Δ.1. */
  decisionTypeUids?: readonly string[];
  receiverAfm?: string;
  /** All of these. Diavgeia matches other endings of a word by itself. */
  words?: readonly string[];
  /** Looks for the words in the document's text, not in its subject. */
  inText?: boolean;
}

/** Matches decisions by any mix of filters, each checked as above. */
export function diavgeiaDecisionMatch(
  filters: DiavgeiaDecisionFilters,
): string {
  const { organizationUid, decisionTypeUids = [], receiverAfm } = filters;
  const field = filters.inText ? "content" : "subject";
  const types = decisionTypeUids.map((uid) => {
    if (!/^[\p{L}\d.]+$/u.test(uid)) {
      throw new Error(`Not a Diavgeia decision type: ${uid}`);
    }
    return `decisionTypeUid:"${uid}"`;
  });
  const parts = [
    ...(organizationUid ? [diavgeiaOrganizationMatch(organizationUid)] : []),
    ...(types.length ? [`(${types.join(" OR ")})`] : []),
    ...(receiverAfm ? [receiverMatch(receiverAfm)] : []),
    ...(filters.words ?? [])
      .map((word) => word.replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim())
      .filter(Boolean)
      .map((word) => `${field}:"${word}"`),
  ];
  if (!parts.length) throw new Error("Diavgeia search needs a filter");
  return parts.join(" AND ");
}

/** Diavgeia cuts a longer range to end this many days after it starts. */
const DIAVGEIA_MAX_WINDOW_DAYS = 180;

/**
 * Splits a date range into the windows Diavgeia accepts, so history can be
 * read window by window instead of being silently cut short.
 */
export function diavgeiaDateWindows(
  from: string,
  to: string,
): { from: string; to: string }[] {
  if (!DATE.test(from) || !DATE.test(to)) {
    throw new Error("Diavgeia search dates must be YYYY-MM-DD");
  }
  const windows: { from: string; to: string }[] = [];
  // YYYY-MM-DD strings compare in date order.
  for (let start = from; start <= to;) {
    const limit = addDays(start, DIAVGEIA_MAX_WINDOW_DAYS);
    const end = limit < to ? limit : to;
    windows.push({ from: start, to: end });
    start = addDays(end, 1);
  }
  return windows;
}

/**
 * Whether an amount is a receiver's tax ID typed into the wrong field, as in
 * 9ΝΣ8ΟΚΟΙ-ΠΤΞ: a phone bill of 94,019,245 € to 094019245 (checked 31 December
 * 2026). Placeholders such as 000000010 can equal a real amount.
 */
function isTaxId(
  amount: number,
  ...parties: (DiavgeiaParty | null | undefined)[]
): boolean {
  return (
    amount >= 1_000_000 &&
    parties.some((party) => Number(party?.afm) === amount)
  );
}

/**
 * Diavgeia calls a decision's beneficiaries "sponsors"; malformed entries are
 * skipped, and an amount that is a tax ID is left out.
 */
export function diavgeiaBeneficiaries(
  decision: DiavgeiaDecision,
): DiavgeiaBeneficiary[] {
  return entries(beneficiarySchema, decision.extraFieldValues?.sponsor).map(
    (entry) =>
      entry.expenseAmount &&
      isTaxId(entry.expenseAmount.amount, entry.sponsorAFMName)
        ? { ...entry, expenseAmount: null }
        : entry,
  );
}

/** A commitment's budget lines, without the amounts that are tax IDs. */
function budgetLines(decision: DiavgeiaDecision) {
  return entries(
    budgetLineSchema,
    decision.extraFieldValues?.amountWithKae,
  ).map((line) =>
    line.amountWithVAT && isTaxId(line.amountWithVAT, line.sponsorAFMName)
      ? { ...line, amountWithVAT: null }
      : line,
  );
}

export interface DiavgeiaReceiverShare {
  /** How the decision spells the receiver's name, once per mention. */
  names: string[];
  /** In euros; null when the decision assigns this receiver no amount. */
  amount: number | null;
}

/**
 * What a decision assigns to one receiver. Each type keeps it in its own
 * field: payments and expense approvals list beneficiaries (`sponsor`),
 * commitments list budget lines (`amountWithKae`), and awards and contracts
 * name contractors (`person`) against one total (`awardAmount`,
 * `contractAmount`). A total shared by several contractors has no split, so
 * it counts only when the receiver is the sole contractor.
 */
export function diavgeiaReceiverShare(
  decision: DiavgeiaDecision,
  afm: string,
): DiavgeiaReceiverShare {
  const fields = decision.extraFieldValues ?? {};
  const names: string[] = [];
  const amounts: number[] = [];
  const mention = (party?: DiavgeiaParty | null) => {
    if (party?.afm !== afm) return false;
    // Bodies type names by hand, stray spaces included.
    const name = party.name?.replace(/\s+/g, " ").trim();
    if (name) names.push(name);
    return true;
  };

  for (const entry of diavgeiaBeneficiaries(decision)) {
    if (
      mention(entry.sponsorAFMName) &&
      entry.expenseAmount?.currency === "EUR"
    ) {
      amounts.push(entry.expenseAmount.amount);
    }
  }
  for (const line of budgetLines(decision)) {
    if (
      mention(line.sponsorAFMName) &&
      typeof line.amountWithVAT === "number"
    ) {
      amounts.push(line.amountWithVAT);
    }
  }
  const contractors = entries(partySchema, fields.person);
  const named = contractors.filter((party) => mention(party)).length;
  if (named && contractors.length === 1) {
    const total = moneySchema.safeParse(
      fields.awardAmount ?? fields.contractAmount,
    ).data;
    if (total?.currency === "EUR" && !isTaxId(total.amount, ...contractors)) {
      amounts.push(total.amount);
    }
  }

  return {
    names,
    amount: amounts.length ? amounts.reduce((sum, value) => sum + value) : null,
  };
}

/**
 * A decision's id (ΑΔΑ): letters or digits with Greek capitals around a dash,
 * such as 9ΒΨΜ46ΜΠΤΜ-ΔΡΘ. How long it is depends on the body and the year: of
 * 5,100 from every kind of body, 2010 to 2026, the first part had 5 to 10
 * (a municipality's ΨΕΥΙΩΗ5-ΓΚΖ), and the second three, or one or two in 2010
 * and 2011 (4ΑΘΓΙ-ΦΡ). Checked 30 December 2026.
 */
export function isDiavgeiaAda(value: string): boolean {
  return /^[0-9A-ZΑ-Ω]{5,10}-[0-9A-ZΑ-Ω]{1,3}$/u.test(value);
}

export interface DiavgeiaMoney {
  /** In euros; null when the decision has no amount in a field of its own. */
  amount: number | null;
  /** Who the money goes to, as the body typed them. */
  receivers: DiavgeiaParty[];
}

/** A decision's whole amount and who gets it, wherever its type keeps them. */
export function diavgeiaMoney(decision: DiavgeiaDecision): DiavgeiaMoney {
  const fields = decision.extraFieldValues ?? {};
  const total = moneySchema.safeParse(
    fields.awardAmount ?? fields.contractAmount ?? fields.estimatedAmount,
  ).data;
  const beneficiaries = diavgeiaBeneficiaries(decision);
  const lines = budgetLines(decision);
  // Grants have only this one; a commitment also has its budget lines.
  const whole = moneySchema.safeParse(fields.amountWithVAT).data;
  const amounts = total
    ? total.currency === "EUR"
      ? [total.amount]
      : []
    : beneficiaries.length
      ? beneficiaries.flatMap(({ expenseAmount }) =>
          expenseAmount?.currency === "EUR" ? [expenseAmount.amount] : [],
        )
      : lines.length
        ? lines.flatMap(({ amountWithVAT }) => amountWithVAT ?? [])
        : whole?.currency === "EUR"
          ? [whole.amount]
          : [];
  const receivers = new Map<string, DiavgeiaParty>();
  for (const party of [
    ...entries(partySchema, fields.person),
    ...entries(partySchema, fields.donationReceiver),
    ...entries(partySchema, fields.grantee),
    ...[...beneficiaries, ...lines].map((entry) => entry.sponsorAFMName),
  ]) {
    const key = party?.afm || party?.name;
    if (party && key && !receivers.has(key)) receivers.set(key, party);
  }
  const real = amounts.filter(
    (amount) => !isTaxId(amount, ...receivers.values()),
  );
  return {
    amount: real.length ? real.reduce((sum, value) => sum + value) : null,
    receivers: [...receivers.values()],
  };
}

/** The signed PDF of a decision. */
export function diavgeiaDocumentUrl(ada: string): string {
  return `https://diavgeia.gov.gr/doc/${encodeURIComponent(ada)}`;
}

/** The body that pays, which can differ from the issuing organization. */
export function diavgeiaPayer(
  decision: DiavgeiaDecision,
): DiavgeiaParty | null {
  return partySchema.safeParse(decision.extraFieldValues?.org).data ?? null;
}

export interface DiavgeiaDecisionList {
  /** Newest window first. */
  decisions: DiavgeiaDecision[];
  /**
   * How many decisions match in the windows that were reached; windows
   * skipped after `maxPages` are not counted.
   */
  total: number;
  /** False when `maxPages` stopped the read early. */
  complete: boolean;
}

/**
 * The most Diavgeia gives at once. It takes 1.2 seconds, against 0.7 for 100
 * (measured 31 December 2026), and too many requests get a 429.
 */
const LIST_PAGE_SIZE = 500;

export interface DiavgeiaClientOptions extends TransportOptions {
  baseUrl?: string;
}

export function createDiavgeiaClient(options: DiavgeiaClientOptions = {}) {
  const baseUrl = options.baseUrl ?? DIAVGEIA_BASE_URL;

  async function getJson(path: string): Promise<unknown> {
    const url = `${baseUrl}${path}`;
    const response = await send(
      url,
      { headers: { accept: "application/json" } },
      options,
    );
    return readJson(SOURCE, url, response);
  }

  /** One page of an advanced search, failing if Diavgeia cut the dates. */
  async function searchMatching(
    match: string,
    search: { from?: string; to?: string; page?: number; size?: number },
  ): Promise<DiavgeiaSearchResult> {
    const params = new URLSearchParams({
      q: withDates(match, search.from, search.to),
      page: String(search.page ?? 0),
      size: String(search.size ?? 100),
    });
    const result = searchResultSchema.parse(
      await getJson(`/search/advanced.json?${params}`),
    );
    // Diavgeia echoes the query it actually ran; a different end date means
    // it cut the range and the results are incomplete.
    const query = result.info.query;
    if (search.to && query && !query.includes(`DT(${search.to}T23:59:59)`)) {
      throw new Error(
        `Diavgeia narrowed the date range to ${query}; split it with diavgeiaDateWindows`,
      );
    }
    return result;
  }

  /**
   * Reads every decision matching `match` between two dates, window by
   * window, up to `maxPages` requests of 500 decisions in total.
   */
  async function listMatching(
    match: string,
    range: { from: string; to: string },
    maxPages: number,
  ): Promise<DiavgeiaDecisionList> {
    const decisions: DiavgeiaDecision[] = [];
    let total = 0;
    let requests = 0;
    let complete = true;
    const windows = diavgeiaDateWindows(range.from, range.to).reverse();
    for (const window of windows) {
      for (let page = 0; ; page++) {
        if (requests === maxPages) {
          complete = false;
          break;
        }
        requests++;
        const result = await searchMatching(match, {
          ...window,
          page,
          size: LIST_PAGE_SIZE,
        });
        if (page === 0) total += result.info.total;
        decisions.push(...result.decisions);
        const read = page * result.info.size + result.info.actualSize;
        if (result.info.actualSize === 0 || read >= result.info.total) break;
      }
    }
    return { decisions, total, complete };
  }

  return {
    searchByReceiver: (search: DiavgeiaReceiverSearch) =>
      searchMatching(receiverMatch(search.receiverAfm), search),

    /**
     * One page of a search by any mix of filters, latest first. Its
     * `info.total` counts them all, so counting needs no reading.
     */
    searchDecisions: (
      filters: DiavgeiaDecisionFilters,
      range: { from: string; to: string; page?: number; size?: number },
    ) => searchMatching(diavgeiaDecisionMatch(filters), range),

    listByReceiver(
      search: { receiverAfm: string; from: string; to: string },
      { maxPages = 10 }: { maxPages?: number } = {},
    ): Promise<DiavgeiaDecisionList> {
      return listMatching(receiverMatch(search.receiverAfm), search, maxPages);
    },

    /** One organization's decisions, optionally of one type such as "Β.2.2". */
    listByOrganization(
      search: {
        organizationUid: string;
        decisionTypeUid?: string;
        from: string;
        to: string;
      },
      { maxPages = 10 }: { maxPages?: number } = {},
    ): Promise<DiavgeiaDecisionList> {
      return listMatching(
        diavgeiaOrganizationMatch(
          search.organizationUid,
          search.decisionTypeUid,
        ),
        search,
        maxPages,
      );
    },

    /** Every active public body, about 5,400 entries and 2.5 MB. */
    async listOrganizations(): Promise<DiavgeiaOrganization[]> {
      return z
        .object({ organizations: z.array(organizationSchema) })
        .parse(await getJson("/organizations.json?status=active"))
        .organizations;
    },

    /** Labels for decision type codes such as "Β.2.2". */
    async listDecisionTypes(): Promise<DiavgeiaDecisionType[]> {
      return z
        .object({ decisionTypes: z.array(decisionTypeSchema) })
        .parse(await getJson("/types.json")).decisionTypes;
    },
  };
}

export type DiavgeiaClient = ReturnType<typeof createDiavgeiaClient>;

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function entries<T>(schema: z.ZodType<T>, value: unknown): T[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const parsed = schema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}
